const express = require("express");
const User = require("../models/User");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();

const sanitizeUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  settings: user.settings || {}
});

router.get("/me", requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json(sanitizeUser(user));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put("/me", requireAuth, async (req, res) => {
  try {
    const { name } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: "Name is required" });
    }

    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });

    user.name = String(name).trim();
    await user.save();

    res.json(sanitizeUser(user));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/settings", requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json(user.settings || {});
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put("/settings", requireAuth, async (req, res) => {
  try {
    const updates = req.body || {};
    const allowedKeys = [
      "autoplay",
      "crossfade",
      "highQuality",
      "privateSession",
      "notifications",
      "showActivity",
      "adPersonalization",
      "dataSharing",
      "plan",
      "emailMarketing",
      "emailProductUpdates"
    ];
    const allowedPlans = ["free", "plus", "pro"];

    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    if (!user.settings || typeof user.settings !== "object") {
      user.settings = {};
    }

    allowedKeys.forEach((key) => {
      if (typeof updates[key] === "boolean") {
        user.settings[key] = updates[key];
      }
      if (key === "plan" && typeof updates.plan === "string") {
        const plan = updates.plan.trim().toLowerCase();
        if (allowedPlans.includes(plan)) {
          user.settings.plan = plan;
        }
      }
    });

    await user.save();
    res.json(user.settings);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Export user data (JSON) for download
router.get("/export", requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.userId).lean();
    if (!user) return res.status(404).json({ error: "User not found" });

    // Remove sensitive fields
    delete user.password;
    delete user.googleId;

    res.json({ exportedAt: new Date().toISOString(), user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Provide lightweight session info based on the incoming request
router.get("/sessions", requireAuth, async (req, res) => {
  try {
    const session = {
      id: `current-${Date.now()}`,
      ip: req.ip || req.connection?.remoteAddress || null,
      userAgent: req.headers["user-agent"] || "",
      startedAt: new Date().toISOString(),
      current: true
    };
    res.json([session]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete account (remove user document)
router.delete("/me", requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    await User.deleteOne({ _id: req.userId });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
