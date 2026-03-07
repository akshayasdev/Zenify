const express = require("express");
const http = require("http");
const cors = require("cors");
const mongoose = require("mongoose");
mongoose.set("bufferCommands", false);
mongoose.set("bufferTimeoutMS", 0);
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const Room = require("./models/Room");

const app = express();
const server = http.createServer(app);

const { Server } = require("socket.io");

// Allowlisted origins; defaults cover local dev HTTPS/HTTP and LAN.
const DEFAULT_ORIGINS = [
  "https://localhost:5173",
  "http://localhost:5173",
  "https://127.0.0.1:5173",
  "http://127.0.0.1:5173",
  "https://192.168.1.4:5173",
  "http://192.168.1.4:5173",
  "https://localhost:5180",
  "http://localhost:5180",
  "https://127.0.0.1:5180",
  "http://127.0.0.1:5180",
  "https://192.168.1.4:5180",
  "http://192.168.1.4:5180",
  "http://localhost:5000"
];

const envOrigins = String(process.env.FRONTEND_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

const allowedOrigins = envOrigins.length ? envOrigins : DEFAULT_ORIGINS;

const corsOriginHandler = (origin, callback) => {
  // Allow same-origin (no origin header) for curl/server-to-server
  if (!origin) return callback(null, true);

  if (allowedOrigins.includes(origin)) return callback(null, true);

  try {
    const url = new URL(origin);
    const hostOk =
      url.hostname === "localhost" ||
      url.hostname === "127.0.0.1" ||
      url.hostname.startsWith("192.168.");
    const portOk = !url.port || /^(5[0-9]{3}|3[0-9]{3})$/.test(url.port); // Allow dev ports 3000-5999
    if (hostOk && portOk) return callback(null, true);
  } catch (_e) {
    // fall through
  }

  return callback(new Error(`CORS blocked for origin ${origin}`), false);
};

const io = new Server(server, {
  cors: {
    origin: corsOriginHandler,
    methods: ["GET", "POST"],
    credentials: true
  }
});

/* =========================
   MIDDLEWARE
========================= */
app.use(
  cors({
    origin: corsOriginHandler,
    credentials: true
  })
);
app.use(express.json());

/* =========================
   STATIC FILE SERVING
========================= */
app.use("/audio", express.static(path.join(__dirname, "audio")));
app.use("/covers", express.static(path.join(__dirname, "covers")));

/* =========================
   DATABASE
========================= */
const MONGO_URI = String(process.env.MONGO_URI || "").trim();
const hasMongoUri = Boolean(MONGO_URI);
const hasMongoPlaceholders =
  /<[^>]+>/.test(MONGO_URI) ||
  /PASTE_URLENCODED_PASSWORD_HERE|your_db_user|your_urlencoded_db_password/i.test(MONGO_URI);

const connectMongo = async () => {
  if (!hasMongoUri || hasMongoPlaceholders) {
    console.error("MongoDB URI is missing or still contains placeholders in backend/.env");
    return false;
  }

  try {
    await mongoose.connect(MONGO_URI, {
      serverSelectionTimeoutMS: 10000,
      connectTimeoutMS: 10000,
      socketTimeoutMS: 20000,
      maxPoolSize: 10
    });
    console.log("MongoDB connected");
    return true;
  } catch (err) {
    console.error("MongoDB connection error", err);
    return false;
  }
};

/* =========================
   ROUTES
========================= */
app.use("/api/auth", require("./routes/auth"));
app.use("/api/user", require("./routes/user"));
app.use("/api/songs", require("./routes/songs"));
app.use("/api/playlists", require("./routes/playlists"));
app.use("/api/albums", require("./routes/albums"));
app.use("/api/youtube", require("./routes/youtube"));

app.get("/", (req, res) => {
  res.send("Zenify backend running 🚀");
});

/* =========================
   ROOM STORE (IN MEMORY)
========================= */
const rooms = {};
const socketPresence = new Map();
const normalizeRoomName = (value) => String(value || "").trim().toLowerCase();
const ROOM_SYNC_INTERVAL_MS = 1000;
const PLAY_START_DELAY_MS = 900;
const MAX_ROOM_QUEUE = 300;
const MAX_ROOM_HISTORY = 120;
const ROOM_ID_LENGTH = 6;
const normalizeRoomId = (value) => String(value || "").trim();
const isValidRoomId = (value) =>
  new RegExp(`^\\d{${ROOM_ID_LENGTH}}$`).test(normalizeRoomId(value));
const randomRoomId = () =>
  String(Math.floor(Math.random() * Math.pow(10, ROOM_ID_LENGTH))).padStart(
    ROOM_ID_LENGTH,
    "0"
  );

const getRoomEntryById = (roomId) => {
  const normalized = normalizeRoomId(roomId);
  if (!normalized) return null;

  return (
    Object.values(rooms).find(
      (room) => normalizeRoomId(room?.roomId) === normalized
    ) || null
  );
};

const generateUniqueRoomId = async (reserved = new Set()) => {
  const takenInMemory = new Set(
    Object.values(rooms)
      .map((room) => normalizeRoomId(room?.roomId))
      .filter((candidate) => isValidRoomId(candidate))
  );

  for (let attempt = 0; attempt < 64; attempt += 1) {
    const candidate = randomRoomId();
    if (reserved.has(candidate) || takenInMemory.has(candidate)) continue;

    if (mongoose.connection.readyState === 1) {
      const exists = await Room.exists({ roomId: candidate });
      if (exists) continue;
    }

    return candidate;
  }

  let fallback = String(Date.now() % Math.pow(10, ROOM_ID_LENGTH)).padStart(
    ROOM_ID_LENGTH,
    "0"
  );
  while (reserved.has(fallback) || takenInMemory.has(fallback)) {
    fallback = randomRoomId();
  }
  return fallback;
};

/* =========================
   RESTORE ROOMS (SAFE)
========================= */
const restoreRooms = async () => {
  if (mongoose.connection.readyState !== 1) {
    console.warn("Skipping room restore because MongoDB is not connected");
    return;
  }

  try {
    const savedRooms = await Room.find({});
    const reservedRoomIds = new Set();

    for (const r of savedRooms) {
      let roomId = normalizeRoomId(r.roomId);
      if (!isValidRoomId(roomId) || reservedRoomIds.has(roomId)) {
        roomId = await generateUniqueRoomId(reservedRoomIds);
        try {
          await Room.updateOne({ _id: r._id }, { roomId });
        } catch (err) {
          console.error(`Failed to backfill roomId for ${r.roomName}`, err);
        }
      }

      reservedRoomIds.add(roomId);

      rooms[r.roomName] = {
        roomName: r.roomName,
        roomId,
        users: r.users || [],
        hostName: r.hostName || null,
        coHosts: Array.isArray(r.coHosts) ? r.coHosts : [],
        currentSong: sanitizeSongPayload(r.currentSong),
        queue: Array.isArray(r.queue) ? r.queue.map(sanitizeSongPayload).filter(Boolean).slice(-MAX_ROOM_QUEUE) : [],
        history: Array.isArray(r.history) ? r.history.map(sanitizeSongPayload).filter(Boolean).slice(0, MAX_ROOM_HISTORY) : [],
        isPlaying: false,
        startedAt: null,
        pausedAt: 0,
        syncVersion: 0,
        reactions: { like: [], dislike: [] },
        lastActive: new Date()
      };
    }
    console.log("Restored rooms:", Object.keys(rooms));
  } catch (err) {
    console.error("Room restore failed", err);
  }
};

/* =========================
   SAVE ROOM
========================= */
const trimRoomCollections = (room) => {
  if (!room || typeof room !== "object") return;

  if (!Array.isArray(room.queue)) {
    room.queue = [];
  } else if (room.queue.length > MAX_ROOM_QUEUE) {
    room.queue = room.queue.slice(-MAX_ROOM_QUEUE);
  }

  if (!Array.isArray(room.history)) {
    room.history = [];
  } else if (room.history.length > MAX_ROOM_HISTORY) {
    room.history = room.history.slice(0, MAX_ROOM_HISTORY);
  }
};

const sanitizeSongPayload = (song) => {
  if (!song || typeof song !== "object") return null;

  const clean = {
    _id: String(song._id || "").trim(),
    title: String(song.title || "").trim(),
    artist: String(song.artist || "").trim(),
    coverUrl: String(song.coverUrl || "").trim(),
    audioUrl: String(song.audioUrl || "").trim(),
    youtubeUrl: String(song.youtubeUrl || "").trim(),
    youtubeVideoId: String(song.youtubeVideoId || "").trim()
  };

  const rawDuration = Number(song.duration);
  if (Number.isFinite(rawDuration) && rawDuration > 0) {
    clean.duration = rawDuration;
  }

  if (!clean.title) return null;
  if (!clean.artist) clean.artist = "Unknown";
  if (!clean.coverUrl) {
    clean.coverUrl = "https://placehold.co/300x300/0f172a/94a3b8?text=Song";
  }

  if (!clean._id) delete clean._id;
  if (!clean.audioUrl) delete clean.audioUrl;
  if (!clean.youtubeUrl) delete clean.youtubeUrl;
  if (!clean.youtubeVideoId) delete clean.youtubeVideoId;

  return clean;
};

const toPersistableRoom = (room) => ({
  roomName: room.roomName,
  roomId: normalizeRoomId(room.roomId || ""),
  users: Array.isArray(room.users) ? room.users : [],
  coHosts: Array.isArray(room.coHosts) ? room.coHosts : [],
  hostName: room.hostName || null,
  currentSong: room.currentSong || null,
  isPlaying: !!room.isPlaying,
  queue: Array.isArray(room.queue) ? room.queue : [],
  history: Array.isArray(room.history) ? room.history : [],
  skipVotes: Array.isArray(room.skipVotes) ? room.skipVotes : [],
  lastActive: room.lastActive || new Date()
});

const persistRoom = async (roomName) => {
  const room = rooms[roomName];
  if (!room) return;
  if (mongoose.connection.readyState !== 1) return;

  if (!isValidRoomId(room.roomId)) {
    room.roomId = await generateUniqueRoomId();
  }

  trimRoomCollections(room);
  room.lastActive = new Date();

  try {
    await Room.updateOne({ roomName }, toPersistableRoom(room), { upsert: true });
  } catch (err) {
    console.error(`Failed to persist room ${roomName}`, err);
  }
};

const ensureRoomHasId = async (roomName) => {
  const normalizedRoomName = normalizeRoomName(roomName);
  const room = rooms[normalizedRoomName];
  if (!room) return "";

  const existingRoomId = normalizeRoomId(room.roomId);
  if (isValidRoomId(existingRoomId)) return existingRoomId;

  const roomId = await generateUniqueRoomId();
  room.roomId = roomId;
  await persistRoom(normalizedRoomName);
  return roomId;
};

const hasAudioUrl = (song) => !!String(song?.audioUrl || "").trim();
const getYouTubeVideoId = (song) => {
  const directId = String(song?.youtubeVideoId || "").trim();
  if (directId) return directId;

  const rawUrl = String(song?.youtubeUrl || "").trim();
  if (!rawUrl) return "";

  try {
    const url = new URL(rawUrl);
    const host = String(url.hostname || "").toLowerCase();

    if (host.includes("youtube.com")) {
      if (url.pathname === "/watch") {
        return String(url.searchParams.get("v") || "").trim();
      }

      if (url.pathname.startsWith("/shorts/")) {
        return String(url.pathname.split("/")[2] || "").trim();
      }
    }

    if (host.includes("youtu.be")) {
      return String(url.pathname.replace("/", "") || "").trim();
    }
  } catch {
    return "";
  }

  return "";
};
const hasPlayableSource = (song) => hasAudioUrl(song) || !!getYouTubeVideoId(song);

/* =========================
   SEEK CALCULATION (BULLETPROOF)
========================= */
const getSeek = (room) => {
  if (!room.currentSong) return 0;

  if (!room.isPlaying) {
    return room.pausedAt || 0;
  }

  if (!room.startedAt) {
    room.startedAt = Date.now();
    return room.pausedAt || 0;
  }

  if (Date.now() < room.startedAt) {
    return room.pausedAt || 0;
  }

  const elapsed = (Date.now() - room.startedAt) / 1000;
  return Math.max(0, elapsed + (room.pausedAt || 0));
};

const bumpSyncVersion = (room) => {
  room.syncVersion = Number(room.syncVersion || 0) + 1;
};

const scheduleRoomStart = (room) => {
  room.startedAt = Date.now() + PLAY_START_DELAY_MS;
};

/* =========================
   EMIT ROOM STATE (SAFE)
========================= */
const emitRoomState = (roomName) => {
  const room = rooms[roomName];
  if (!room) return;

  if (room.currentSong && !hasPlayableSource(room.currentSong)) {
    room.currentSong = null;
    room.isPlaying = false;
    room.startedAt = null;
    room.pausedAt = 0;
    bumpSyncVersion(room);
  }

  if (room.isPlaying && !room.startedAt) {
    room.startedAt = Date.now();
  }

  io.to(roomName).emit("sync-state", {
    song: room.currentSong,
    isPlaying: room.isPlaying,
    seek: getSeek(room),
    baseSeek: room.pausedAt || 0,
    emittedAt: Date.now(),
    playAt: room.isPlaying ? room.startedAt || null : null,
    syncVersion: Number(room.syncVersion || 0)
  });

  io.to(roomName).emit("song-reactions", {
    like: room.reactions.like.length,
    dislike: room.reactions.dislike.length
  });
};

/* =========================
   GLOBAL RESYNC
========================= */
setInterval(() => {
  Object.keys(rooms).forEach((roomName) => {
    const room = rooms[roomName];
    if (!room || !room.currentSong || !room.isPlaying) return;

    const members = io.sockets.adapter.rooms.get(roomName);
    if (!members || members.size === 0) return;

    emitRoomState(roomName);
  });
}, ROOM_SYNC_INTERVAL_MS);

const getRoomMetaByName = async (rawRoomName) => {
  const normalizedRoomName = normalizeRoomName(rawRoomName);
  if (!normalizedRoomName) return null;

  if (rooms[normalizedRoomName]) {
    const roomId = await ensureRoomHasId(normalizedRoomName);
    return { roomName: normalizedRoomName, roomId };
  }

  if (mongoose.connection.readyState !== 1) return null;

  const roomDoc = await Room.findOne({ roomName: normalizedRoomName }).select("roomName roomId");
  if (!roomDoc) return null;

  const roomId = isValidRoomId(roomDoc.roomId)
    ? normalizeRoomId(roomDoc.roomId)
    : await generateUniqueRoomId();

  if (!isValidRoomId(roomDoc.roomId)) {
    try {
      await Room.updateOne({ _id: roomDoc._id }, { roomId });
    } catch (err) {
      console.error(`Failed to backfill roomId for ${normalizedRoomName}`, err);
    }
  }

  return { roomName: normalizedRoomName, roomId };
};

const getRoomMetaById = async (rawRoomId) => {
  const normalizedRoomId = normalizeRoomId(rawRoomId);
  if (!isValidRoomId(normalizedRoomId)) return null;

  const roomEntry = getRoomEntryById(normalizedRoomId);
  if (roomEntry?.roomName) {
    return {
      roomName: normalizeRoomName(roomEntry.roomName),
      roomId: normalizedRoomId
    };
  }

  if (mongoose.connection.readyState !== 1) return null;

  const roomDoc = await Room.findOne({ roomId: normalizedRoomId }).select("roomName roomId");
  if (!roomDoc?.roomName) return null;

  return {
    roomName: normalizeRoomName(roomDoc.roomName),
    roomId: normalizedRoomId
  };
};

app.get("/api/room/by-name/:roomName", async (req, res) => {
  try {
    const roomMeta = await getRoomMetaByName(req.params.roomName);
    if (!roomMeta) {
      return res.status(404).json({ error: "Room not found" });
    }
    return res.json(roomMeta);
  } catch {
    return res.status(500).json({ error: "Failed to fetch room details" });
  }
});

app.get("/api/room/resolve/:roomId", async (req, res) => {
  try {
    const roomMeta = await getRoomMetaById(req.params.roomId);
    if (!roomMeta) {
      return res.status(404).json({ error: "Room not found" });
    }
    return res.json(roomMeta);
  } catch {
    return res.status(500).json({ error: "Failed to resolve room" });
  }
});

/* =========================
   CREATE ROOM
========================= */
app.post("/api/room/create", async (req, res) => {
  let { roomName } = req.body;
  if (!roomName) return res.status(400).json({ error: "Room name required" });

  roomName = roomName.trim().toLowerCase();

  const exists = await Room.findOne({ roomName }).select("roomName roomId");
  if (exists) {
    const existingRoomId = isValidRoomId(exists.roomId)
      ? normalizeRoomId(exists.roomId)
      : await generateUniqueRoomId();

    if (!isValidRoomId(exists.roomId)) {
      await Room.updateOne({ _id: exists._id }, { roomId: existingRoomId });
    }

    return res.status(400).json({ error: "Room already exists", roomName, roomId: existingRoomId });
  }

  const roomId = await generateUniqueRoomId();

  const room = {
    roomName,
    roomId,
    users: [],
    hostName: null,
    coHosts: [],
    currentSong: null,
    isPlaying: false,
    queue: [],
    history: [],
    reactions: { like: [], dislike: [] },
    startedAt: null,
    pausedAt: 0,
    syncVersion: 0,
    lastActive: new Date()
  };

  rooms[roomName] = room;
  await Room.create(room);

  res.json({ roomName, roomId });
});

/* =========================
   PLAY NEXT (FIXED)
========================= */
const playNext = async (roomName) => {
  const room = rooms[roomName];
  if (!room) return;

  if (room.queue.length === 0) {
    room.currentSong = null;
    room.isPlaying = false;
    room.startedAt = null;
    room.pausedAt = 0;
    bumpSyncVersion(room);
    room.reactions = { like: [], dislike: [] };

    emitRoomState(roomName);
    await persistRoom(roomName);
    return;
  }

  let nextSong = null;
  while (room.queue.length > 0 && !nextSong) {
    const candidate = room.queue.shift();
    if (hasPlayableSource(candidate)) {
      nextSong = candidate;
    }
  }

  if (!nextSong) {
    room.currentSong = null;
    room.isPlaying = false;
    room.startedAt = null;
    room.pausedAt = 0;
    bumpSyncVersion(room);
    room.reactions = { like: [], dislike: [] };

    io.to(roomName).emit("queue-update", room.queue);
    emitRoomState(roomName);
    await persistRoom(roomName);
    return;
  }

  if (room.currentSong) {
    room.history.unshift(room.currentSong);
  }

  room.currentSong = nextSong;
  room.isPlaying = true;
  scheduleRoomStart(room);
  room.pausedAt = 0;
  bumpSyncVersion(room);
  room.reactions = { like: [], dislike: [] };

  io.to(roomName).emit("queue-update", room.queue);
  emitRoomState(roomName);

  await persistRoom(roomName);
};

const getLiveUsers = (roomName) => {
  const users = [];

  socketPresence.forEach(({ roomName: joinedRoom, userName }) => {
    if (joinedRoom !== roomName) return;
    const candidate = String(userName || "").trim();
    if (!candidate) return;
    if (!users.some((existing) => sameUser(existing, candidate))) {
      users.push(candidate);
    }
  });

  return users;
};

const emitRoomUsers = async (roomName) => {
  const room = rooms[roomName];
  if (!room) return;

  const previousHost = room.hostName || null;
  const liveUsers = getLiveUsers(roomName);
  room.users = liveUsers;

  const hasHostInRoom = room.hostName
    ? liveUsers.some((userName) => sameUser(userName, room.hostName))
    : false;

  const coHostsInRoom = Array.isArray(room.coHosts)
    ? room.coHosts.filter((u) => liveUsers.some((user) => sameUser(user, u)))
    : [];
  room.coHosts = coHostsInRoom;

  if (!hasHostInRoom) {
    if (coHostsInRoom.length > 0) {
      room.hostName = coHostsInRoom[0];
      room.coHosts = coHostsInRoom.slice(1);
    } else {
      room.hostName = liveUsers[0] || null;
    }
  } else {
    const canonicalHost =
      liveUsers.find((userName) => sameUser(userName, room.hostName)) || room.hostName;
    room.hostName = canonicalHost;
  }

  io.to(roomName).emit("room-users", liveUsers);
  io.to(roomName).emit("host-info", room.hostName || "");
  io.to(roomName).emit("cohosts-info", room.coHosts || []);

  if (previousHost && room.hostName && !sameUser(room.hostName, previousHost)) {
    io.to(roomName).emit("system-message", {
      text: `${room.hostName} is now the host`
    });
  }

  await persistRoom(roomName);
};

const removeSocketFromRoom = async (socket) => {
  const presence = socketPresence.get(socket.id);
  if (!presence) return;

  const { roomName, userName } = presence;
  const room = rooms[roomName];
  const wasHost =
    String(room?.hostName || "").trim().toLowerCase() ===
    String(userName || "").trim().toLowerCase();

  socketPresence.delete(socket.id);
  socket.leave(roomName);

  await emitRoomUsers(roomName);

  if (room && (wasHost || (Array.isArray(room.users) && room.users.length === 0))) {
    room.currentSong = null;
    room.isPlaying = false;
    room.startedAt = null;
    room.pausedAt = 0;
    bumpSyncVersion(room);
    room.reactions = { like: [], dislike: [] };

    emitRoomState(roomName);
    await persistRoom(roomName);
  }

  io.to(roomName).emit("system-message", {
    text: `${userName} left the room`
  });
};

const getSocketPresence = (socket, roomName) => {
  const presence = socketPresence.get(socket.id);
  if (!presence) return null;
  if (presence.roomName !== roomName) return null;
  return presence;
};

const isSocketHost = (socket, roomName) => {
  const room = rooms[roomName];
  if (!room) return false;
  const presence = getSocketPresence(socket, roomName);
  if (!presence) return false;
  return sameUser(room.hostName, presence.userName);
};

const isSocketCoHost = (socket, roomName) => {
  const room = rooms[roomName];
  if (!room || !Array.isArray(room.coHosts)) return false;
  const presence = getSocketPresence(socket, roomName);
  if (!presence) return false;
  return room.coHosts.some((u) => sameUser(u, presence.userName));
};

const denyRoomAction = (socket, message = "Only host can perform this action") => {
  socket.emit("room-action-denied", { message });
};

const sameUser = (a, b) =>
  String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

const isHostAction = (socket, roomName, actorName = "") => {
  const room = rooms[roomName];
  if (!room) return false;
  if (isSocketHost(socket, roomName) || isSocketCoHost(socket, roomName)) return true;
  if (sameUser(room.hostName, actorName)) return true;
  return Array.isArray(room.coHosts) && room.coHosts.some((u) => sameUser(u, actorName));
};

/* =========================
   SOCKET EVENTS
========================= */
io.on("connection", (socket) => {
  console.log("🟢 Socket connected:", socket.id);

  socket.on("clock-sync", (_payload = {}, ack = () => {}) => {
    ack({ serverNow: Date.now() });
  });

  socket.on("join-room", async ({ roomName, userName }) => {
    roomName = normalizeRoomName(roomName);
    userName = String(userName || "Guest").trim() || "Guest";

    const room = rooms[roomName];
    if (!room) {
      socket.emit("join-error", "Room not found");
      return;
    }

    const existingPresence = socketPresence.get(socket.id);
    if (
      existingPresence &&
      existingPresence.roomName === roomName &&
      sameUser(existingPresence.userName, userName)
    ) {
      socket.join(roomName);
      await emitRoomUsers(roomName);
      io.to(roomName).emit("queue-update", room.queue);
      emitRoomState(roomName);
      return;
    }

    await removeSocketFromRoom(socket);

    socket.join(roomName);
    socketPresence.set(socket.id, { roomName, userName });

    await emitRoomUsers(roomName);
    io.to(roomName).emit("queue-update", room.queue);
    io.to(roomName).emit("system-message", {
      text: `${userName} joined the room`
    });

    emitRoomState(roomName);
  });

  socket.on("leave-room", async () => {
    await removeSocketFromRoom(socket);
  });

  socket.on("get-room-state", ({ roomName }) => {
    emitRoomState(normalizeRoomName(roomName));
  });

  socket.on("send-message", ({ roomName, user, message }) => {
    if (!roomName) return;
    const normalizedRoomName = normalizeRoomName(roomName);
    const room = rooms[normalizedRoomName];
    if (!room || !message || !String(message).trim()) return;

    socket.to(normalizedRoomName).emit("receive-message", {
      user: user || "Guest",
      message: String(message).trim(),
      time: new Date().toISOString()
    });
  });

  socket.on("add-to-queue", async ({ roomName, song, by }, ack = () => {}) => {
    roomName = normalizeRoomName(roomName);
    const room = rooms[roomName];

    if (!room || !song) {
      ack({ ok: false, message: "Room or song not found" });
      return;
    }

    const safeSong = sanitizeSongPayload(song);
    if (!safeSong || !hasPlayableSource(safeSong)) {
      ack({ ok: false, message: "Song has no playable source" });
      return;
    }

    let presence = getSocketPresence(socket, roomName);
    const fallbackUserName = String(by || presence?.userName || "Guest").trim() || "Guest";

    if (!presence) {
      const existingPresence = socketPresence.get(socket.id);
      if (existingPresence && existingPresence.roomName !== roomName) {
        await removeSocketFromRoom(socket);
      }

      socket.join(roomName);
      socketPresence.set(socket.id, { roomName, userName: fallbackUserName });
      await emitRoomUsers(roomName);
      presence = getSocketPresence(socket, roomName);
    }

    const addedBy = String(presence?.userName || fallbackUserName).trim() || "Guest";
    if (!isHostAction(socket, roomName, addedBy)) {
      denyRoomAction(socket, "Only host or co-hosts can add songs");
      ack({ ok: false, message: "Only host or co-hosts can add songs" });
      return;
    }
    room.queue.push({ ...safeSong, addedBy });
    trimRoomCollections(room);
    io.to(roomName).emit("queue-update", room.queue);
    io.to(roomName).emit("system-message", {
      text: `${addedBy} added "${safeSong.title}" by ${safeSong.artist} to the queue`
    });

    if (!room.currentSong) {
      await playNext(roomName);
    } else {
      await persistRoom(roomName);
    }

    ack({ ok: true, songId: safeSong._id || `${safeSong.title}-${safeSong.artist}` });
  });

  socket.on("remove-from-queue", async ({ roomName, songId, song }, ack = () => {}) => {
    roomName = normalizeRoomName(roomName);
    const room = rooms[roomName];

    if (!room) {
      ack({ ok: false, message: "Room not found" });
      return;
    }

    const presence = getSocketPresence(socket, roomName);
    if (!presence) {
      ack({ ok: false, message: "Join room first" });
      return;
    }

    const normalizedSongId = String(songId || song?._id || "").trim();
    const normalizedTitle = String(song?.title || "").trim().toLowerCase();
    const normalizedArtist = String(song?.artist || "").trim().toLowerCase();

    const queuedIndex = room.queue.findIndex((queuedSong) => {
      const queuedId = String(queuedSong?._id || "").trim();
      if (normalizedSongId && queuedId) {
        return queuedId === normalizedSongId;
      }

      if (!normalizedTitle) return false;
      return (
        String(queuedSong?.title || "").trim().toLowerCase() === normalizedTitle &&
        String(queuedSong?.artist || "").trim().toLowerCase() === normalizedArtist
      );
    });

    if (queuedIndex === -1) {
      ack({ ok: false, message: "Song not found in queue" });
      return;
    }

    room.queue.splice(queuedIndex, 1);
    io.to(roomName).emit("queue-update", room.queue);
    await persistRoom(roomName);

    ack({ ok: true, songId: normalizedSongId });
  });


  socket.on("play-now", async ({ roomName, song, by }) => {
    roomName = normalizeRoomName(roomName);
    const room = rooms[roomName];
    if (!room || !song) return;
    const safeSong = sanitizeSongPayload(song);
    if (!safeSong || !hasPlayableSource(safeSong)) {
      denyRoomAction(socket, "Song has no playable source");
      return;
    }
    if (!isHostAction(socket, roomName, by)) {
      denyRoomAction(socket);
      return;
    }

    const queuedIndex = room.queue.findIndex((queuedSong) => {
      if (safeSong._id && queuedSong._id) {
        return queuedSong._id === safeSong._id;
      }

      return (
        queuedSong.title === safeSong.title &&
        queuedSong.artist === safeSong.artist
      );
    });

    if (queuedIndex !== -1) {
      room.queue.splice(queuedIndex, 1);
      io.to(roomName).emit("queue-update", room.queue);
    }

    if (room.currentSong) {
      room.history.unshift(room.currentSong);
      trimRoomCollections(room);
    }

    room.currentSong = { ...safeSong, addedBy: by };
    room.isPlaying = true;
    scheduleRoomStart(room);
    room.pausedAt = 0;
    bumpSyncVersion(room);
    room.reactions = { like: [], dislike: [] };

    emitRoomState(roomName);
    io.to(roomName).emit("system-message", {
      text: `${by} started playing "${safeSong.title}" by ${safeSong.artist}`
    });
    await persistRoom(roomName);
  });

  socket.on("pause-room", async ({ roomName, by }) => {
    roomName = normalizeRoomName(roomName);
    const room = rooms[roomName];
    if (!room || !room.isPlaying) return;
    if (!isHostAction(socket, roomName, by)) {
      denyRoomAction(socket);
      return;
    }

    room.pausedAt = getSeek(room);
    room.isPlaying = false;
    bumpSyncVersion(room);

    emitRoomState(roomName);
    await persistRoom(roomName);
  });

  socket.on("resume-room", async ({ roomName, by }) => {
    roomName = normalizeRoomName(roomName);
    const room = rooms[roomName];
    if (!room || !room.currentSong) return;
    if (!isHostAction(socket, roomName, by)) {
      denyRoomAction(socket);
      return;
    }

    scheduleRoomStart(room);
    room.isPlaying = true;
    bumpSyncVersion(room);

    emitRoomState(roomName);
    await persistRoom(roomName);
  });

  socket.on("song-ended", async ({ roomName, by }) => {
    roomName = normalizeRoomName(roomName);
    if (!isHostAction(socket, roomName, by)) {
      denyRoomAction(socket);
      return;
    }
    await playNext(roomName);
  });

  socket.on("play-prev", async ({ roomName, by }) => {
    roomName = normalizeRoomName(roomName);
    const room = rooms[roomName];
    if (!room || room.history.length === 0) return;
    if (!isHostAction(socket, roomName, by)) {
      denyRoomAction(socket);
      return;
    }

    const prevSong = room.history.shift();
    if (room.currentSong) {
      room.queue.unshift(room.currentSong);
      trimRoomCollections(room);
    }

    room.currentSong = prevSong;
    scheduleRoomStart(room);
    room.pausedAt = 0;
    room.isPlaying = true;
    bumpSyncVersion(room);
    room.reactions = { like: [], dislike: [] };

    io.to(roomName).emit("queue-update", room.queue);
    emitRoomState(roomName);

    await persistRoom(roomName);
  });

  socket.on("react-song", async ({ roomName, user, type, by }) => {
    roomName = normalizeRoomName(roomName);
    const room = rooms[roomName];
    if (!room || !room.currentSong) return;
    const presence = getSocketPresence(socket, roomName);
    if (!presence) return;

    const voter = String(presence.userName || by || user || "").trim();
    if (!voter) return;

    if (!room.reactions || typeof room.reactions !== "object") {
      room.reactions = { like: [], dislike: [] };
    }

    const voteType = type === "dislike" ? "dislike" : "like";
    const hadLike = room.reactions.like.some((u) => sameUser(u, voter));
    const hadDislike = room.reactions.dislike.some((u) => sameUser(u, voter));

    room.reactions.like = room.reactions.like.filter((u) => !sameUser(u, voter));
    room.reactions.dislike = room.reactions.dislike.filter((u) => !sameUser(u, voter));

    if (voteType === "like" && !hadLike) {
      room.reactions.like.push(voter);
    }

    if (voteType === "dislike" && !hadDislike) {
      room.reactions.dislike.push(voter);
    }

    emitRoomState(roomName);
    await persistRoom(roomName);
  });

  socket.on("transfer-host", async ({ roomName, targetUser, by }) => {
    roomName = normalizeRoomName(roomName);
    const room = rooms[roomName];
    if (!room || !targetUser) return;
    if (!isHostAction(socket, roomName, by)) {
      denyRoomAction(socket, "Only current host or co-hosts can transfer host rights");
      return;
    }

    const liveUsers = getLiveUsers(roomName);
    const matchedTarget = liveUsers.find((userName) => sameUser(userName, targetUser));
    if (!matchedTarget) {
      denyRoomAction(socket, "Target user is not present in the room");
      return;
    }

    if (sameUser(room.hostName, matchedTarget)) return;

    room.coHosts = (room.coHosts || []).filter((u) => !sameUser(u, matchedTarget));
    room.hostName = matchedTarget;
    io.to(roomName).emit("host-info", room.hostName);
    io.to(roomName).emit("cohosts-info", room.coHosts || []);
    io.to(roomName).emit("system-message", {
      text: `${matchedTarget} is now the host`
    });

    await persistRoom(roomName);
  });

  socket.on("set-cohost", async ({ roomName, targetUser, add, by }, ack = () => {}) => {
    roomName = normalizeRoomName(roomName);
    const room = rooms[roomName];
    if (!room || !targetUser) {
      ack({ ok: false, message: "Room or user not found" });
      return;
    }

    if (!isHostAction(socket, roomName, by)) {
      denyRoomAction(socket, "Only host or co-host can manage co-hosts");
      ack({ ok: false, message: "Only host or co-host can manage co-hosts" });
      return;
    }

    const liveUsers = getLiveUsers(roomName);
    const matchedTarget = liveUsers.find((userName) => sameUser(userName, targetUser));
    if (!matchedTarget) {
      ack({ ok: false, message: "Target user is not present in the room" });
      return;
    }

    room.coHosts = Array.isArray(room.coHosts) ? room.coHosts : [];

    if (add) {
      if (!room.coHosts.some((u) => sameUser(u, matchedTarget)) && !sameUser(room.hostName, matchedTarget)) {
        room.coHosts.push(matchedTarget);
      }
    } else {
      room.coHosts = room.coHosts.filter((u) => !sameUser(u, matchedTarget));
    }

    io.to(roomName).emit("cohosts-info", room.coHosts);
    io.to(roomName).emit("system-message", {
      text: add
        ? `${matchedTarget} is now a co-host`
        : `${matchedTarget} is no longer a co-host`
    });

    await persistRoom(roomName);
    ack({ ok: true, coHosts: room.coHosts });
  });

  socket.on("disconnect", async () => {
    await removeSocketFromRoom(socket);
  });
});

/* =========================
   START SERVER
========================= */
const PORT = Number(process.env.PORT || 5000);

const startServer = async () => {
  await connectMongo();
  await restoreRooms();

  const onListenError = (err) => {
    if (err && err.code === "EADDRINUSE") {
      console.error(
        `Port ${PORT} is already in use. Another backend instance is running. Stop it first or change PORT in backend/.env`
      );
      process.exit(0);
      return;
    }

    console.error("Failed to start HTTP server", err);
    process.exit(1);
  };

  server.once("error", onListenError);
  server.listen(PORT, () => {
    server.off("error", onListenError);
    console.log(`Server running on ${PORT}`);
  });
};

startServer().catch((err) => {
  console.error("Failed to start server", err);
  process.exit(1);
});



