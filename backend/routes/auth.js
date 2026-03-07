const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const User = require("../models/User");

const router = express.Router();
const GOOGLE_TOKEN_INFO_URL = "https://oauth2.googleapis.com/tokeninfo";

const normalizeEmail = (value) => String(value || "").trim().toLowerCase();

const signUserToken = (userId) =>
  jwt.sign({ id: userId }, process.env.JWT_SECRET, { expiresIn: "7d" });

const ensureDatabaseConnected = (res) => {
  if (mongoose.connection.readyState === 1) return true;
  res.status(503).json({ error: "Database not connected. Check MONGO_URI in backend/.env" });
  return false;
};

const buildAuthResponse = (user) => ({
  token: signUserToken(user._id),
  user: {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role
  }
});

const verifyGoogleIdToken = async (idToken, audience) => {
  const url = new URL(GOOGLE_TOKEN_INFO_URL);
  url.searchParams.set("id_token", String(idToken || "").trim());

  const response = await fetch(url, { method: "GET" });
  if (!response.ok) return null;

  const payload = await response.json().catch(() => null);
  if (!payload) return null;

  const tokenAud = String(payload.aud || "").trim();
  const emailVerified = String(payload.email_verified || "").toLowerCase() === "true";

  if (!tokenAud || tokenAud !== audience || !emailVerified) {
    return null;
  }

  return payload;
};

/* =========================
   SIGNUP
========================= */
router.post("/signup", async (req, res) => {
  try {
    if (!ensureDatabaseConnected(res)) return;

    const { name, email, password } = req.body;
    const normalizedEmail = normalizeEmail(email);

    if (!name || !normalizedEmail || !password) {
      return res.status(400).json({ error: "All fields required" });
    }

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(400).json({ error: "Email already exists" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      authProvider: "local",
      password: hashedPassword
    });

    res.status(201).json(buildAuthResponse(user));
  } catch (err) {
    console.error("Signup error:", err);
    res.status(500).json({ error: "Server error" });
  }
});

/* =========================
   LOGIN
========================= */
router.post("/login", async (req, res) => {
  try {
    if (!ensureDatabaseConnected(res)) return;

    const { email, password } = req.body;
    const normalizedEmail = normalizeEmail(email);

    if (!normalizedEmail || !password) {
      return res.status(400).json({ error: "All fields required" });
    }

    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(400).json({ error: "Invalid credentials" });
    }

    if (!user.password) {
      return res.status(400).json({ error: "This account uses Google login" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      console.warn(`Login failed for ${normalizedEmail}: password mismatch`);
      return res.status(400).json({ error: "Invalid credentials" });
    }

    console.log(`Login successful for ${normalizedEmail}`);
    res.json(buildAuthResponse(user));
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Server error" });
  }
});

/* =========================
   GOOGLE LOGIN
========================= */
router.post("/google", async (req, res) => {
  try {
    if (!ensureDatabaseConnected(res)) return;

    const googleClientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
    const idToken = String(req.body?.idToken || "").trim();

    if (!googleClientId) {
      return res.status(500).json({ error: "Google login is not configured" });
    }

    if (!idToken) {
      return res.status(400).json({ error: "Google token required" });
    }

    const payload = await verifyGoogleIdToken(idToken, googleClientId);
    if (!payload) {
      return res.status(401).json({ error: "Invalid Google token" });
    }

    const email = normalizeEmail(payload.email);
    const googleId = String(payload.sub || "").trim();
    const fallbackName = email.includes("@") ? email.split("@")[0] : "User";
    const name = String(payload.name || payload.given_name || fallbackName).trim();

    if (!email || !googleId) {
      return res.status(400).json({ error: "Invalid Google account data" });
    }

    let user = await User.findOne({
      $or: [{ googleId }, { email }]
    });

    if (!user) {
      user = await User.create({
        name,
        email,
        authProvider: "google",
        googleId
      });
    } else {
      if (user.googleId && user.googleId !== googleId) {
        return res.status(400).json({ error: "Google account mismatch for this email" });
      }

      user.googleId = user.googleId || googleId;
      if (!String(user.name || "").trim()) {
        user.name = name;
      }

      if (!String(user.authProvider || "").trim()) {
        user.authProvider = "google";
      }

      await user.save();
    }

    res.json(buildAuthResponse(user));
  } catch (err) {
    console.error("Google login error:", err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;
