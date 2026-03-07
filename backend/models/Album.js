const mongoose = require("mongoose");

const albumSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true
    },
    artist: {
      type: String,
      required: true
    },
    year: {
      type: Number,
      default: null
    },
    coverUrl: {
      type: String,
      default: ""
    },
    albumType: {
      type: String,
      enum: ["custom", "movie"],
      default: "custom"
    },
    songs: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Song"
      }
    ]
  },
  { timestamps: true }
);

module.exports = mongoose.model("Album", albumSchema);
