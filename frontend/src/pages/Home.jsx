import "../styles/home.css";
import { Check, Heart, ListPlus, Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { addSongToPlaylist, getPlaylists } from "../api/playlistApi";
import socket from "../socket";

const ROOM_SESSION_EVENT = "room-session-updated";
const API_ROOT = String(import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");
const API_BASE = API_ROOT.endsWith("/api") ? API_ROOT : `${API_ROOT}/api`;
const FAVORITE_IDS_KEY = "favoriteSongIds";
const FAVORITE_SONGS_KEY = "favoriteSongsById";
const sameSongMap = (a, b) => {
  const left = a && typeof a === "object" ? a : {};
  const right = b && typeof b === "object" ? b : {};
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  for (const key of leftKeys) {
    if (!!left[key] !== !!right[key]) return false;
  }
  return true;
};

const sanitizeSongForPersistence = (song = {}) => ({
  _id: String(song._id || "").trim(),
  title: String(song.title || "").trim(),
  artist: String(song.artist || "").trim(),
  coverUrl: String(song.coverUrl || "").trim(),
  audioUrl: String(song.audioUrl || "").trim(),
  youtubeUrl: String(song.youtubeUrl || "").trim(),
  youtubeVideoId: String(song.youtubeVideoId || "").trim()
});

const sanitizeSongForPlaylist = (song = {}) => {
  const payload = sanitizeSongForPersistence(song);
  if (!payload.artist) payload.artist = "YouTube";
  return payload;
};

const Home = ({
  songs,
  currentSong,
  isPlaying,
  onSongSelect,
  setPlaying,
  showNotification,
  onLoadMoreSongs,
  canLoadMoreSongs = false,
  isLoadingMoreSongs = false
}) => {
  const navigate = useNavigate();
  const loadTriggerRef = useRef(null);
  const getSongKey = useCallback((song) => {
    if (!song) return "";
    const id = String(song._id || "").trim();
    if (id) return id;
    const audioUrl = String(song.audioUrl || "").trim();
    if (audioUrl) return `audio:${audioUrl}`;
    const title = String(song.title || "").trim().toLowerCase();
    const artist = String(song.artist || "").trim().toLowerCase();
    if (!title) return "";
    return `${title}-${artist}`;
  }, []);
  const readAddedSongsForActiveRoom = useCallback(() => {
    try {
      const roomName = String(localStorage.getItem("roomSession") || "")
        .trim()
        .toLowerCase();
      if (!roomName) return {};
      const raw = localStorage.getItem(`roomAddedSongs:${roomName}`);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }, []);

  const readFavoriteSongIds = useCallback(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(FAVORITE_IDS_KEY) || "[]");
      return Array.isArray(stored) ? stored : [];
    } catch {
      return [];
    }
  }, []);

  const readFavoriteSongsMap = useCallback(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(FAVORITE_SONGS_KEY) || "{}");
      return stored && typeof stored === "object" ? stored : {};
    } catch {
      return {};
    }
  }, []);

  const [addedSongs, setAddedSongs] = useState(() => readAddedSongsForActiveRoom());
  const [favoriteSongIds, setFavoriteSongIds] = useState(() => readFavoriteSongIds());
  const [playlists, setPlaylists] = useState([]);
  const [playlistPickerSongId, setPlaylistPickerSongId] = useState("");
  const [isAddingToPlaylist, setIsAddingToPlaylist] = useState(false);
  const user = JSON.parse(localStorage.getItem("user"));
  const userName = String(user?.name || "Guest").trim();

  const loadPlaylists = useCallback(async () => {
    try {
      const data = await getPlaylists();
      const list = Array.isArray(data) ? data : [];
      setPlaylists(list);
      return list;
    } catch (err) {
      if (typeof showNotification === "function") {
        showNotification(err.message || "Could not load playlists");
      }
      return [];
    }
  }, [showNotification]);

  useEffect(() => {
    const onDenied = (payload) => {
      if (typeof showNotification === "function") {
        showNotification(payload?.message || "Only host can perform this action");
      }
    };

    socket.on("room-action-denied", onDenied);

    return () => {
      socket.off("room-action-denied", onDenied);
    };
  }, [showNotification]);

  useEffect(() => {
    const syncFavorites = () => {
      const nextIds = readFavoriteSongIds();
      setFavoriteSongIds((prev) => (JSON.stringify(prev) === JSON.stringify(nextIds) ? prev : nextIds));
    };

    const onStorage = (event) => {
      const key = String(event?.key || "");
      if (key && key !== FAVORITE_IDS_KEY && key !== FAVORITE_SONGS_KEY) return;
      syncFavorites();
    };

    window.addEventListener("favorites-updated", syncFavorites);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("favorites-updated", syncFavorites);
      window.removeEventListener("storage", onStorage);
    };
  }, [readFavoriteSongIds]);

  useEffect(() => {
    const roomName = String(localStorage.getItem("roomSession") || "")
      .trim()
      .toLowerCase();
    if (!roomName) return;
    const storageKey = `roomAddedSongs:${roomName}`;
    const nextRaw = JSON.stringify(addedSongs);
    if (localStorage.getItem(storageKey) === nextRaw) return;
    localStorage.setItem(storageKey, nextRaw);
  }, [addedSongs]);

  useEffect(() => {
    const refresh = () => {
      const latest = readAddedSongsForActiveRoom();
      setAddedSongs((prev) => (sameSongMap(prev, latest) ? prev : latest));
    };
    const onStorage = (event) => {
      const key = String(event?.key || "");
      if (
        key &&
        key !== "roomSession" &&
        key !== "roomExitRequested" &&
        !key.startsWith("roomAddedSongs:")
      ) {
        return;
      }
      refresh();
    };

    window.addEventListener(ROOM_SESSION_EVENT, refresh);
    window.addEventListener("storage", onStorage);

    return () => {
      window.removeEventListener(ROOM_SESSION_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, [readAddedSongsForActiveRoom]);

  useEffect(() => {
    const roomName = String(localStorage.getItem("roomSession") || "")
      .trim()
      .toLowerCase();
    if (!roomName) return undefined;

    const onQueueUpdate = (nextQueue) => {
      const queue = Array.isArray(nextQueue) ? nextQueue : [];
      const nextAddedSongs = {};

      queue.forEach((queuedSong) => {
        const key = getSongKey(queuedSong);
        if (!key) return;
        nextAddedSongs[key] = true;
      });

      setAddedSongs((prev) => (sameSongMap(prev, nextAddedSongs) ? prev : nextAddedSongs));
    };

    socket.on("queue-update", onQueueUpdate);

    return () => {
      socket.off("queue-update", onQueueUpdate);
    };
  }, [getSongKey]);

  useEffect(() => {
    loadPlaylists();
  }, [loadPlaylists]);

  useEffect(() => {
    if (!onLoadMoreSongs || !canLoadMoreSongs) return undefined;

    const target = loadTriggerRef.current;
    if (!target) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry?.isIntersecting) return;
        if (isLoadingMoreSongs) return;
        onLoadMoreSongs();
      },
      {
        root: null,
        rootMargin: "280px 0px 220px 0px",
        threshold: 0.01
      }
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, [canLoadMoreSongs, isLoadingMoreSongs, onLoadMoreSongs, songs.length]);

  const playNow = (song) => {
    const currentKey = getSongKey(currentSong);
    const clickedKey = getSongKey(song);
    if (currentKey && clickedKey && currentKey === clickedKey) {
      setPlaying((p) => !p);
      return;
    }

    onSongSelect(song);
    setPlaying(true);
  };

  const addToRoom = (song) => {
    const songKey = getSongKey(song);
    if (!songKey) return;

    const roomName = String(localStorage.getItem("roomSession") || "")
      .trim()
      .toLowerCase();
    const exitRequested = localStorage.getItem("roomExitRequested") === "1";

    if (!roomName || roomName === "undefined" || roomName === "null" || exitRequested) {
      if (typeof showNotification === "function") {
        showNotification("Join a room first, then add songs");
      }
      return;
    }

    const isInQueue = !!addedSongs[songKey];
    if (isInQueue) {
      if (typeof showNotification === "function") {
        showNotification(`"${song.title}" already added`);
      }
      return;
    }

    const ensureRoomExists = async () => {
      try {
        const response = await fetch(`${API_BASE}/room/create`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roomName })
        });

        if (response.ok) return true;

        const payload = await response.json().catch(() => ({}));
        const errorText = String(payload?.error || "").toLowerCase();
        return response.status === 400 && errorText.includes("already exists");
      } catch {
        return false;
      }
    };

    const emitAdd = (attempt = 0) => {
      socket.emit("join-room", {
        roomName,
        userName
      });

      socket.emit(
        "add-to-queue",
        {
          roomName,
          song,
          by: userName
        },
        async (result) => {
          if (!result?.ok) {
            const message = String(result?.message || "Could not add song to room");
            const roomMissing = /room.*not found/i.test(message);

            if (roomMissing && attempt === 0) {
              const ensured = await ensureRoomExists();
              if (ensured) {
                emitAdd(1);
                return;
              }
            }

            if (typeof showNotification === "function") {
              showNotification(message);
            }
            return;
          }

          setAddedSongs((prev) => {
            const next = { ...prev };
            next[songKey] = true;
            return next;
          });

          if (typeof showNotification === "function") {
            showNotification(`Added "${song.title}" to room`);
          }

          const roomId = String(localStorage.getItem("roomSessionId") || "").trim();
          const roomPath = roomId
            ? `/room/${roomName}/${roomId}`
            : `/room/${roomName}`;
          navigate(roomPath);
        }
      );
    };

    if (!socket.connected) {
      socket.connect();
      const onConnect = () => {
        socket.off("connect", onConnect);
        emitAdd();
      };
      socket.on("connect", onConnect);
      return;
    }

    emitAdd();
  };

  const toggleFavorite = (song) => {
    const songId = getSongKey(song);
    if (!songId) return;

    const favoriteSongsMap = readFavoriteSongsMap();
    const isRemoving = favoriteSongIds.includes(songId);
    const nextIds = isRemoving
      ? favoriteSongIds.filter((id) => id !== songId)
      : [...favoriteSongIds, songId];

    if (isRemoving) {
      delete favoriteSongsMap[songId];
    } else {
      favoriteSongsMap[songId] = sanitizeSongForPersistence(song);
    }

    setFavoriteSongIds(nextIds);
    localStorage.setItem(FAVORITE_IDS_KEY, JSON.stringify(nextIds));
    localStorage.setItem(FAVORITE_SONGS_KEY, JSON.stringify(favoriteSongsMap));
    window.dispatchEvent(new Event("favorites-updated"));

    if (typeof showNotification === "function") {
      showNotification(
        isRemoving
          ? `Removed "${song?.title || "song"}" from favourites`
          : `Added "${song?.title || "song"}" to favourites`
      );
    }
  };

  const openPlaylistPicker = async (songId) => {
    if (!songId) return;

    if (playlistPickerSongId === songId) {
      setPlaylistPickerSongId("");
      return;
    }

    const latestPlaylists = await loadPlaylists();
    if (!latestPlaylists.length) {
      if (typeof showNotification === "function") {
        showNotification("Create a playlist first");
      }
      setPlaylistPickerSongId("");
      return;
    }

    setPlaylistPickerSongId(songId);
  };

  const addToPlaylist = async (song, playlist) => {
    if (!song || !playlist?._id) return;
    const payload = sanitizeSongForPlaylist(song);

    try {
      setIsAddingToPlaylist(true);
      await addSongToPlaylist(
        playlist._id,
        payload._id || getSongKey(payload),
        payload
      );
      setPlaylistPickerSongId("");
      if (typeof showNotification === "function") {
        showNotification(`Added "${payload.title || song.title}" to "${playlist.name}"`);
      }
    } catch (err) {
      if (typeof showNotification === "function") {
        showNotification(err.message || "Could not add song to playlist");
      }
    } finally {
      setIsAddingToPlaylist(false);
    }
  };

  const currentSongKey = getSongKey(currentSong);

  return (
    <div className="home">
      <h2 className="home-title">Your Music</h2>
      <p className="home-subtitle">Calm music for focused listening</p>

      <div className="songs-grid">
        {songs.length === 0 && (
          <p style={{ color: "#9ca3af" }}>No songs found</p>
        )}

        {songs.map((song, index) => {
          const songKey = getSongKey(song);
          const isActive = songKey && songKey === currentSongKey;
          const isAdded = !!addedSongs[songKey];
          const isFavorite = !!songKey && favoriteSongIds.includes(songKey);
          const cardKey = songKey || `${song.title}-${song.artist}-${index}`;

          return (
            <div
              key={cardKey}
              className={`song-card ${isActive ? "active" : ""}`}
            >
              <div className="cover-wrapper">
                <img
                  src={song.coverUrl}
                  alt={song.title}
                  className="song-cover"
                />

                <button
                  type="button"
                  className="card-play-btn"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    playNow(song);
                  }}
                >
                  {isActive && isPlaying ? "⏸" : "  ▶"}
                </button>

                <button
                  type="button"
                  className={`card-queue-btn ${isAdded ? "queued" : ""}`}
                  title="Add to room queue"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    addToRoom(song);
                  }}
                >
                  {isAdded ? <Check size={18} /> : <Plus size={18} />}
                </button>

                <button
                  type="button"
                  className={`card-fav-btn ${isFavorite ? "active" : ""}`}
                  title={isFavorite ? "Remove from favourites" : "Add to favourites"}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    toggleFavorite(song);
                  }}
                >
                  <Heart size={16} fill={isFavorite ? "currentColor" : "none"} />
                </button>

                <button
                  type="button"
                  className={`card-playlist-btn ${playlistPickerSongId === songKey ? "active" : ""}`}
                  title="Add to playlist"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    openPlaylistPicker(songKey);
                  }}
                >
                  <ListPlus size={16} />
                </button>

                {isActive && isPlaying && (
                  <div className="equalizer">
                    <span />
                    <span />
                    <span />
                  </div>
                )}

                {playlistPickerSongId === songKey && (
                  <div className="playlist-picker" onClick={(e) => e.stopPropagation()}>
                    <div className="playlist-picker-header">
                      <span>Add to playlist</span>
                      <button
                        type="button"
                        className="playlist-picker-close"
                        onClick={() => setPlaylistPickerSongId("")}
                        disabled={isAddingToPlaylist}
                      >
                        <X size={14} />
                      </button>
                    </div>
                    <div className="playlist-picker-list">
                      {playlists.map((playlist) => (
                        <button
                          key={playlist._id}
                          type="button"
                          className="playlist-picker-item"
                          onClick={() => addToPlaylist(song, playlist)}
                          disabled={isAddingToPlaylist}
                        >
                          {playlist.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="song-title">{song.title}</div>
              <div className="song-artist">{song.artist}</div>
            </div>
          );
        })}

        <div ref={loadTriggerRef} className="songs-load-trigger" />
      </div>

      {isLoadingMoreSongs && (
        <p className="songs-load-text">Loading more songs...</p>
      )}
    </div>
  );
};

export default Home;
