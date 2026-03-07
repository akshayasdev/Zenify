const mongoose = require("mongoose");

const songSchema = new mongoose.Schema(
  {
    title: String,
    artist: String,
    audioUrl: String,
    coverUrl: String,
    youtubeUrl: String,
    youtubeVideoId: String
  },
  { timestamps: true }
);

module.exports = mongoose.model("Song", songSchema);
