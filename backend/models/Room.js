const mongoose = require("mongoose");

const RoomSchema = new mongoose.Schema({
  roomName: { type: String, unique: true },
  roomId: { type: String, unique: true, index: true, sparse: true },
  users: [String],
  hostName: String,
  coHosts: [String],
  currentSong: Object,
  isPlaying: Boolean,
  queue: [Object],
  history: [Object],
  skipVotes: [String],
  lastActive: { type: Date, default: Date.now }
});

module.exports = mongoose.model("Room", RoomSchema);
