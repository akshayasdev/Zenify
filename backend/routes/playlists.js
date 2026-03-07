const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const Playlist = require("../models/Playlist");
const Song = require("../models/Song");
const isMongoConnected = () => mongoose.connection.readyState === 1;
const ensureMongoConnection = (res) => {
  if (isMongoConnected()) return true;
  res.status(503).json({ error: "Database not connected. Check MONGO_URI in backend/.env" });
  return false;
};

const buildYouTubeUrl = (videoId) => `https://www.youtube.com/watch?v=${videoId}`;

const extractYouTubeVideoId = (youtubeUrl = "") => {
  if (!youtubeUrl || typeof youtubeUrl !== "string") return "";

  const raw = youtubeUrl.trim();
  if (!raw) return "";
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw;

  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();

    if (host === "youtu.be") {
      return parsed.pathname.replace("/", "").trim();
    }

    if (host.includes("youtube.com")) {
      if (parsed.pathname === "/watch") {
        return String(parsed.searchParams.get("v") || "").trim();
      }

      if (parsed.pathname.startsWith("/shorts/") || parsed.pathname.startsWith("/embed/")) {
        const parts = parsed.pathname.split("/").filter(Boolean);
        return String(parts[1] || "").trim();
      }
    }
  } catch (_) {
    return "";
  }

  return "";
};

const normalizeSongPayload = (song = {}) => {
  const payload = {
    title: String(song.title || "").trim(),
    artist: String(song.artist || "").trim() || "YouTube",
    audioUrl: String(song.audioUrl || "").trim(),
    coverUrl: String(song.coverUrl || "").trim(),
    youtubeVideoId: String(song.youtubeVideoId || "").trim(),
    youtubeUrl: String(song.youtubeUrl || "").trim()
  };

  if (!payload.youtubeVideoId && payload.youtubeUrl) {
    payload.youtubeVideoId = extractYouTubeVideoId(payload.youtubeUrl);
  }

  if (!payload.youtubeUrl && payload.youtubeVideoId) {
    payload.youtubeUrl = buildYouTubeUrl(payload.youtubeVideoId);
  }

  return payload;
};

const resolveSongForPlaylist = async ({ songId, song }) => {
  const normalizedSongId = String(songId || "").trim();

  if (normalizedSongId && mongoose.Types.ObjectId.isValid(normalizedSongId)) {
    const existingSong = await Song.findById(normalizedSongId);
    if (existingSong) return existingSong;
  }

  if (!song || typeof song !== "object") return null;

  const payload = normalizeSongPayload(song);
  if (!payload.title) return null;

  if (payload.youtubeVideoId) {
    const existingByVideoId = await Song.findOne({ youtubeVideoId: payload.youtubeVideoId });
    if (existingByVideoId) {
      let changed = false;

      if (!existingByVideoId.youtubeUrl && payload.youtubeUrl) {
        existingByVideoId.youtubeUrl = payload.youtubeUrl;
        changed = true;
      }

      if (!existingByVideoId.coverUrl && payload.coverUrl) {
        existingByVideoId.coverUrl = payload.coverUrl;
        changed = true;
      }

      if (!existingByVideoId.artist && payload.artist) {
        existingByVideoId.artist = payload.artist;
        changed = true;
      }

      if (!existingByVideoId.title && payload.title) {
        existingByVideoId.title = payload.title;
        changed = true;
      }

      if (changed) await existingByVideoId.save();
      return existingByVideoId;
    }
  }

  return Song.create(payload);
};

/* =========================
   CREATE PLAYLIST
   POST /api/playlists
========================= */
router.post("/", async (req, res) => {
  try {
    if (!ensureMongoConnection(res)) return;
    const { name } = req.body;

    if (!name) {
      return res.status(400).json({ error: "Playlist name is required" });
    }

    const playlist = await Playlist.create({
      name,
      songs: []
    });

    res.status(201).json(playlist);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* =========================
   GET ALL PLAYLISTS
   GET /api/playlists
========================= */
router.get("/", async (req, res) => {
  try {
    if (!ensureMongoConnection(res)) return;
    const playlists = await Playlist.find();
    res.json(playlists);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* =========================
   GET PLAYLIST DETAILS
   GET /api/playlists/:id
========================= */
router.get("/:id", async (req, res) => {
  try {
    if (!ensureMongoConnection(res)) return;
    const playlist = await Playlist.findById(req.params.id).populate("songs");

    if (!playlist) {
      return res.status(404).json({ error: "Playlist not found" });
    }

    res.json(playlist);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* =========================
   ADD SONG TO PLAYLIST
   POST /api/playlists/:id/add-song
========================= */
router.post("/:id/add-song", async (req, res) => {
  try {
    if (!ensureMongoConnection(res)) return;
    const { songId, song } = req.body || {};

    if (!songId && !song) {
      return res.status(400).json({ error: "songId or song payload is required" });
    }

    const playlist = await Playlist.findById(req.params.id);

    if (!playlist) {
      return res.status(404).json({ error: "Playlist not found" });
    }

    const resolvedSong = await resolveSongForPlaylist({ songId, song });
    if (!resolvedSong) {
      return res.status(400).json({ error: "Invalid songId or song payload" });
    }

    const resolvedSongId = resolvedSong._id.toString();
    const alreadyInPlaylist = playlist.songs.some(
      (id) => id.toString() === resolvedSongId
    );

    if (!alreadyInPlaylist) {
      playlist.songs.push(resolvedSong._id);
      await playlist.save();
    }

    const updatedPlaylist = await Playlist.findById(req.params.id).populate("songs");
    res.json(updatedPlaylist);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* =========================
   REMOVE SONG FROM PLAYLIST
   POST /api/playlists/:id/remove-song
========================= */
router.post("/:id/remove-song", async (req, res) => {
  try {
    if (!ensureMongoConnection(res)) return;
    const { songId } = req.body;

    if (!songId) {
      return res.status(400).json({ error: "songId is required" });
    }

    const playlist = await Playlist.findById(req.params.id);

    if (!playlist) {
      return res.status(404).json({ error: "Playlist not found" });
    }

    playlist.songs = playlist.songs.filter((id) => id.toString() !== songId);
    await playlist.save();

    const updatedPlaylist = await Playlist.findById(req.params.id).populate("songs");
    res.json(updatedPlaylist);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
