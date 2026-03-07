const express = require("express");
const Song = require("../models/Song");
const router = express.Router();

const buildYouTubeSearchUrl = (title, artist) => {
  const query = [title, artist].filter(Boolean).join(" ").trim();
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
};

/* GET ALL SONGS */
router.get("/", async (req, res) => {
  try {
    const songs = await Song.find();
    const enriched = songs.map((song) => {
      const plain = song.toObject();
      const direct =
        plain.youtubeUrl ||
        (plain.youtubeVideoId ? `https://www.youtube.com/watch?v=${plain.youtubeVideoId}` : "");
      return {
        ...plain,
        youtubeUrl: direct || buildYouTubeSearchUrl(plain.title, plain.artist)
      };
    });
    res.json(enriched);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ADD SONG */
router.post("/", async (req, res) => {
  try {
    const payload = { ...req.body };
    if (!payload.youtubeUrl && payload.youtubeVideoId) {
      payload.youtubeUrl = `https://www.youtube.com/watch?v=${payload.youtubeVideoId}`;
    }
    const song = await Song.create(payload);
    const plain = song.toObject();
    res.status(201).json({
      ...plain,
      youtubeUrl: plain.youtubeUrl || buildYouTubeSearchUrl(plain.title, plain.artist)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
