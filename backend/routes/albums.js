const express = require("express");
const Album = require("../models/Album");
const Song = require("../models/Song");

const router = express.Router();
const SERVER_BASE = process.env.APP_BASE_URL || "http://localhost:5000";

const MOVIE_ALBUMS = [
  {
    name: "Dragon",
    artist: "Leon James",
    year: 2025,
    coverUrl: `${SERVER_BASE}/covers/madhuvarame.jpg`,
    songTitles: ["Madhuvarame"]
  },
  {
    name: "Dhee",
    artist: "Devi Sri Prasad",
    year: 2007,
    coverUrl: `${SERVER_BASE}/covers/singari.jpg`,
    songTitles: ["Singari"]
  },
  {
    name: "Appudo Ippudo Eppudo",
    artist: "Karthik",
    year: 2024,
    coverUrl: `${SERVER_BASE}/covers/chakori.jpg`,
    songTitles: ["Chakori"]
  },
  {
    name: "Kotha Bangaru Lokam",
    artist: "Mickey J Meyer",
    year: 2008,
    coverUrl: `${SERVER_BASE}/covers/Kothabangarulokam.jpg`,
    songTitles: ["Nijanga Nenena"]
  }
];

const normalizeText = (value) => String(value || "").trim().toLowerCase();

router.post("/", async (req, res) => {
  try {
    const { name, artist, year, coverUrl } = req.body;

    if (!name || !artist) {
      return res.status(400).json({ error: "Album name and artist are required" });
    }

    const album = await Album.create({
      name: String(name).trim(),
      artist: String(artist).trim(),
      year: typeof year === "number" ? year : null,
      coverUrl: coverUrl || "",
      albumType: "custom",
      songs: []
    });

    res.status(201).json(album);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/", async (req, res) => {
  try {
    const albumType = normalizeText(req.query.type);
    const query = {};

    if (albumType === "movie" || albumType === "custom") {
      query.albumType = albumType;
    }

    const albums = await Album.find(query).sort({ createdAt: -1 });
    res.json(albums);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/bootstrap-movies", async (_req, res) => {
  try {
    const songs = await Song.find({}, "_id title");
    const titleToSongId = new Map(
      songs.map((song) => [normalizeText(song.title), song._id.toString()])
    );

    let created = 0;
    let updated = 0;

    for (const movieAlbum of MOVIE_ALBUMS) {
      const songIds = movieAlbum.songTitles
        .map((title) => titleToSongId.get(normalizeText(title)))
        .filter(Boolean);

      let album = await Album.findOne({
        name: movieAlbum.name,
        artist: movieAlbum.artist
      });

      if (!album) {
        await Album.create({
          name: movieAlbum.name,
          artist: movieAlbum.artist,
          year: movieAlbum.year,
          coverUrl: movieAlbum.coverUrl,
          albumType: "movie",
          songs: songIds
        });
        created += 1;
        continue;
      }

      let changed = false;

      if (album.albumType !== "movie") {
        album.albumType = "movie";
        changed = true;
      }

      if (!album.coverUrl && movieAlbum.coverUrl) {
        album.coverUrl = movieAlbum.coverUrl;
        changed = true;
      }

      if (!album.year && movieAlbum.year) {
        album.year = movieAlbum.year;
        changed = true;
      }

      const existingSongIds = new Set(album.songs.map((id) => id.toString()));
      songIds.forEach((songId) => {
        if (!existingSongIds.has(songId)) {
          album.songs.push(songId);
          changed = true;
        }
      });

      if (changed) {
        await album.save();
        updated += 1;
      }
    }

    const albums = await Album.find({ albumType: "movie" }).sort({ createdAt: -1 });
    res.json({ created, updated, albums });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const album = await Album.findById(req.params.id).populate("songs");
    if (!album) {
      return res.status(404).json({ error: "Album not found" });
    }
    res.json(album);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/:id/add-song", async (req, res) => {
  try {
    const { songId } = req.body;
    if (!songId) {
      return res.status(400).json({ error: "songId is required" });
    }

    const album = await Album.findById(req.params.id);
    if (!album) {
      return res.status(404).json({ error: "Album not found" });
    }

    const alreadyAdded = album.songs.some((id) => id.toString() === songId);
    if (!alreadyAdded) {
      album.songs.push(songId);
      await album.save();
    }

    const updated = await Album.findById(req.params.id).populate("songs");
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/:id/remove-song", async (req, res) => {
  try {
    const { songId } = req.body;
    if (!songId) {
      return res.status(400).json({ error: "songId is required" });
    }

    const album = await Album.findById(req.params.id);
    if (!album) {
      return res.status(404).json({ error: "Album not found" });
    }

    album.songs = album.songs.filter((id) => id.toString() !== songId);
    await album.save();

    const updated = await Album.findById(req.params.id).populate("songs");
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
