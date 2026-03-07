const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true
    },
    authProvider: {
      type: String,
      enum: ["local", "google"],
      default: "local"
    },
    googleId: {
      type: String,
      unique: true,
      sparse: true
    },
    password: {
      type: String,
      required: function requiredPassword() {
        return this.authProvider !== "google";
      }
    },
    role: {
      type: String,
      default: "user"
    },
    settings: {
      autoplay: { type: Boolean, default: true },
      crossfade: { type: Boolean, default: false },
      highQuality: { type: Boolean, default: true },
      privateSession: { type: Boolean, default: false },
      notifications: { type: Boolean, default: true },
      showActivity: { type: Boolean, default: false },
      adPersonalization: { type: Boolean, default: true },
      dataSharing: { type: Boolean, default: false },
      plan: {
        type: String,
        enum: ["free", "plus", "pro"],
        default: "free"
      },
      emailMarketing: { type: Boolean, default: true },
      emailProductUpdates: { type: Boolean, default: true }
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model("User", userSchema);
