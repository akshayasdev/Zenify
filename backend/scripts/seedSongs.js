const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
require("dotenv").config();

const Song = require("../models/Song");

const AUDIO_DIR = path.join(__dirname, "..", "audio");
const COVER_DIR = path.join(__dirname, "..", "covers");
const SERVER_BASE = process.env.SEED_SERVER_BASE || "http://localhost:5000";
const DEFAULT_ARTIST = process.env.SEED_DEFAULT_ARTIST || "Zen Beats";

const normalize = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/\.[^/.]+$/, "")
    .replace(/[^a-z0-9]+/g, "");

const titleFromFile = (name) =>
  String(name || "")
    .replace(/\.[^/.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const isAudio = (name) => /\.(mp3|wav|m4a|aac|ogg)$/i.test(name);
const isImage = (name) => /\.(jpg|jpeg|png|webp)$/i.test(name);

async function run() {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is missing in backend/.env");
  }

  if (!fs.existsSync(AUDIO_DIR)) {
    throw new Error(`Audio folder not found: ${AUDIO_DIR}`);
  }

  const coverFiles = fs.existsSync(COVER_DIR)
    ? fs.readdirSync(COVER_DIR).filter(isImage)
    : [];

  const coverMap = new Map();
  for (const file of coverFiles) {
    coverMap.set(normalize(file), file);
  }

  const audioFiles = fs.readdirSync(AUDIO_DIR).filter(isAudio);
  if (audioFiles.length === 0) {
    console.log("No audio files found in backend/audio");
    return;
  }

  await mongoose.connect(process.env.MONGO_URI);

  let inserted = 0;
  let updated = 0;

  for (const audioFile of audioFiles) {
    const baseKey = normalize(audioFile);
    const title = titleFromFile(audioFile);
    const matchedCover = coverMap.get(baseKey) || "";

    const audioUrl = `${SERVER_BASE}/audio/${encodeURIComponent(audioFile)}`;
    const coverUrl = matchedCover
      ? `${SERVER_BASE}/covers/${encodeURIComponent(matchedCover)}`
      : "";

    const existing = await Song.findOne({ audioUrl });
    if (existing) {
      existing.title = title;
      existing.artist = existing.artist || DEFAULT_ARTIST;
      existing.coverUrl = coverUrl;
      await existing.save();
      updated += 1;
    } else {
      await Song.create({
        title,
        artist: DEFAULT_ARTIST,
        audioUrl,
        coverUrl
      });
      inserted += 1;
    }
  }

  console.log(`Songs import complete. Inserted: ${inserted}, Updated: ${updated}`);
  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error("Seed failed:", err.message);
  try {
    await mongoose.disconnect();
  } catch (_) {
    // ignore disconnect error
  }
  process.exit(1);
});
