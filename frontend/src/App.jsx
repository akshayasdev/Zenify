import { useCallback, useEffect, useRef, useState } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";

import Sidebar from "./components/Sidebar";
import TopBar from "./components/TopBar";
import Player from "./components/Player";
import Notification from "./components/Notification";
import RoomPlayer from "./components/RoomPlayer";

import Home from "./pages/Home";
import Music from "./pages/Music";
import Playlists from "./pages/Playlists";
import PlaylistDetails from "./pages/PlaylistDetails";
import Favorites from "./pages/Favorites";
import Albums from "./pages/Albums";
import AlbumDetails from "./pages/AlbumDetails";
import Profile from "./pages/Profile";
import Settings from "./pages/Settings";
import Privacy from "./pages/Privacy";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import RoomView from "./pages/RoomView";
import RoomJoin from "./pages/RoomJoin";

import "./styles/layout.css";

const API_BASE = String(import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");
const ROOM_PLAYBACK_KEY = "roomPlaybackActive";
const RESUME_HOME_PLAYBACK_KEY = "resumeHomePlayback";
const ROOM_SESSION_EVENT = "room-session-updated";
const ROOM_PLAYBACK_EVENT = "room-playback-updated";
const YT_DISCOVERY_QUERIES = [
  "telugu songs",
  "tamil songs",
  "hindi songs",
  "latest songs",
  "new songs 2026",
  "trending music",
  "top hits",
  "bollywood songs",
  "tollywood songs",
  "kollywood songs",
  "romantic songs",
  "melody songs",
  "lofi songs",
  "party songs",
  "workout music",
  "indie songs"
];
const YT_PAGE_SIZE = 50;
const INITIAL_YT_REQUESTS = 2;
const LOAD_MORE_YT_REQUESTS = 2;
const YT_REQUEST_TIMEOUT_MS = 12000;
const YT_CACHE_KEY = "ytSongsCacheV1";

const getSongKey = (song) => {
  if (!song) return "";
  const id = String(song._id || "").trim();
  if (id) return id;
  const audioUrl = String(song.audioUrl || "").trim();
  if (audioUrl) return `audio:${audioUrl}`;
  return `${String(song.title || "").trim().toLowerCase()}-${String(song.artist || "")
    .trim()
    .toLowerCase()}`;
};

const mergeUniqueSongs = (baseList, incomingList) => {
  const seen = new Set(baseList.map(getSongKey).filter(Boolean));
  const merged = [...baseList];

  incomingList.forEach((song) => {
    const key = getSongKey(song);
    if (!key || seen.has(key)) return;
    seen.add(key);
    merged.push(song);
  });

  return merged;
};

const filterSongsByQuery = (list, query) => {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return list;

  // Prioritize title matches first, then artist matches
  const titleMatches = list.filter((song) =>
    song?.title?.toLowerCase().includes(q)
  );
  const artistMatches = list.filter(
    (song) =>
      song?.artist?.toLowerCase().includes(q) &&
      !song?.title?.toLowerCase().includes(q)
  );

  return [...titleMatches, ...artistMatches];
};

const buildYouTubeCursors = (query = "") => {
  const normalized = String(query || "").trim();
  const queries = normalized ? [normalized] : YT_DISCOVERY_QUERIES;

  return queries.map((q) => ({
    query: q,
    pageToken: "",
    exhausted: false,
    failCount: 0
  }));
};

const getYouTubeVideoId = (song) => {
  if (!song) return "";

  const directId = String(song.youtubeVideoId || "").trim();
  if (directId) return directId;

  const rawUrl = String(song.youtubeUrl || "").trim();
  if (!rawUrl) return "";

  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase();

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

const isPlayableSong = (song) =>
  !!(song && (song.audioUrl && String(song.audioUrl).trim()) || getYouTubeVideoId(song));

const readYouTubeSongCache = () => {
  try {
    const raw = localStorage.getItem(YT_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeYouTubeSongCache = (songs) => {
  try {
    const list = Array.isArray(songs) ? songs : [];
    localStorage.setItem(YT_CACHE_KEY, JSON.stringify(list.slice(0, 600)));
  } catch {
    // ignore cache write issues
  }
};

const RoomEntry = () => {
  const exitRequested = localStorage.getItem("roomExitRequested") === "1";
  if (exitRequested) {
    localStorage.removeItem("roomSession");
    localStorage.removeItem("roomSessionId");
    return <RoomJoin />;
  }

  const activeRoom = String(localStorage.getItem("roomSession") || "")
    .trim()
    .toLowerCase();
  const activeRoomId = String(localStorage.getItem("roomSessionId") || "").trim();

  if (activeRoom) {
    const roomPath = activeRoomId
      ? `/room/${activeRoom}/${activeRoomId}`
      : `/room/${activeRoom}`;
    return <Navigate to={roomPath} replace />;
  }

  return <RoomJoin />;
};

const App = () => {
  const location = useLocation();

  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem("user");
    return saved ? JSON.parse(saved) : null;
  });
  const [activeRoomName, setActiveRoomName] = useState(() => {
    const exitRequested = localStorage.getItem("roomExitRequested") === "1";
    if (exitRequested) return "";
    return String(localStorage.getItem("roomSession") || "")
      .trim()
      .toLowerCase();
  });
  const [roomPlaybackActive, setRoomPlaybackActive] = useState(() => {
    try {
      const raw = localStorage.getItem(ROOM_PLAYBACK_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return !!parsed?.playing;
    } catch {
      return false;
    }
  });

  const syncUser = useCallback(() => {
    const serialized = localStorage.getItem("user");
    setUser((prev) => {
      const prevSerialized = prev ? JSON.stringify(prev) : null;
      if (prevSerialized === serialized) {
        return prev;
      }

      try {
        return serialized ? JSON.parse(serialized) : null;
      } catch {
        return null;
      }
    });
  }, []);

  useEffect(() => {
    window.addEventListener("storage", syncUser);
    window.addEventListener("user-updated", syncUser);

    return () => {
      window.removeEventListener("storage", syncUser);
      window.removeEventListener("user-updated", syncUser);
    };
  }, [syncUser]);

  const [songs, setSongs] = useState([]);
  const [filteredSongs, setFilteredSongs] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoadingMoreSongs, setIsLoadingMoreSongs] = useState(false);
  const [canLoadMoreSongs, setCanLoadMoreSongs] = useState(false);
  const [currentSong, setCurrentSong] = useState(() => {
    try {
      const saved = localStorage.getItem("globalCurrentSong");
      const parsed = saved ? JSON.parse(saved) : null;
      return isPlayableSong(parsed) ? parsed : null;
    } catch {
      return null;
    }
  });
  const [isPlaying, setIsPlaying] = useState(false);

  const [notification, setNotification] = useState(null);
  const songsRef = useRef([]);
  const fetchInFlightRef = useRef(false);
  const youtubeCursorRef = useRef(buildYouTubeCursors());
  const debounceSearchRef = useRef(null);
  const notificationTimerRef = useRef(null);

  const showNotification = useCallback((msg) => {
    if (notificationTimerRef.current) {
      clearTimeout(notificationTimerRef.current);
    }
    setNotification(msg);
    notificationTimerRef.current = setTimeout(() => {
      setNotification(null);
      notificationTimerRef.current = null;
    }, 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (notificationTimerRef.current) {
        clearTimeout(notificationTimerRef.current);
      }
    };
  }, []);

  const readActiveRoomName = useCallback(() => {
    const exitRequested = localStorage.getItem("roomExitRequested") === "1";
    if (exitRequested) {
      setActiveRoomName("");
      localStorage.removeItem("roomSessionId");
      return;
    }

    const nextRoom = String(localStorage.getItem("roomSession") || "")
      .trim()
      .toLowerCase();
    setActiveRoomName(nextRoom);
  }, []);

  const readRoomPlayback = useCallback(() => {
    try {
      const raw = localStorage.getItem(ROOM_PLAYBACK_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      setRoomPlaybackActive(!!parsed?.playing);
    } catch {
      setRoomPlaybackActive(false);
    }
  }, []);

  useEffect(() => {
    const roomPathMatch = location.pathname.match(/^\/room\/([^/?#]+)(?:\/([^/?#]+))?/i);
    if (!roomPathMatch) return;

    let roomFromPath = "";
    let roomIdFromPath = "";
    try {
      roomFromPath = decodeURIComponent(roomPathMatch[1] || "")
        .trim()
        .toLowerCase();
      roomIdFromPath = decodeURIComponent(roomPathMatch[2] || "").trim();
    } catch {
      roomFromPath = String(roomPathMatch[1] || "")
        .trim()
        .toLowerCase();
      roomIdFromPath = String(roomPathMatch[2] || "").trim();
    }
    if (!roomFromPath) return;

    const storedRoom = String(localStorage.getItem("roomSession") || "")
      .trim()
      .toLowerCase();

    if (storedRoom !== roomFromPath) {
      localStorage.setItem("roomSession", roomFromPath);
      window.dispatchEvent(new Event(ROOM_SESSION_EVENT));
    }

    if (roomIdFromPath) {
      localStorage.setItem("roomSessionId", roomIdFromPath);
    } else if (storedRoom !== roomFromPath) {
      localStorage.removeItem("roomSessionId");
    }

    if (localStorage.getItem("roomExitRequested") === "1") {
      localStorage.removeItem("roomExitRequested");
      window.dispatchEvent(new Event(ROOM_SESSION_EVENT));
    }
  }, [location.pathname]);

  const isInRoom = location.pathname.startsWith("/room");
  const activeActorName = String(user?.name || "Guest").trim();
  const activeRoomHost = activeRoomName
    ? String(localStorage.getItem(`roomHost:${activeRoomName}`) || "").trim()
    : "";
  const hasActiveRoomSession = !!activeRoomName;
  // Block the home player whenever a room session exists or the room playback flag is set.
  const shouldBlockLocalPlayer = roomPlaybackActive || hasActiveRoomSession;
  const canControlActiveRoom =
    hasActiveRoomSession &&
    !!activeRoomHost &&
    activeRoomHost.toLowerCase() === activeActorName.toLowerCase();

  useEffect(() => {
    console.log(
      "[App] song:",
      currentSong?.title || "(none)",
      "| playing:",
      isPlaying,
      "| shouldBlockLocalPlayer:",
      shouldBlockLocalPlayer,
      "| roomPlaybackActive:",
      roomPlaybackActive,
      "| activeRoom:",
      activeRoomName || "(none)"
    );
  }, [currentSong, isPlaying, shouldBlockLocalPlayer, roomPlaybackActive, activeRoomName]);

  useEffect(() => {
    songsRef.current = songs;
  }, [songs]);

  useEffect(() => {
    readActiveRoomName();
    readRoomPlayback();

    const onStorage = (event) => {
      if (!event.key || event.key === "roomSession" || event.key === "roomExitRequested") {
        readActiveRoomName();
      }
      if (!event.key || event.key === ROOM_PLAYBACK_KEY) {
        readRoomPlayback();
      }
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener(ROOM_SESSION_EVENT, readActiveRoomName);
    window.addEventListener(ROOM_PLAYBACK_EVENT, readRoomPlayback);

    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(ROOM_SESSION_EVENT, readActiveRoomName);
      window.removeEventListener(ROOM_PLAYBACK_EVENT, readRoomPlayback);
    };
  }, [readActiveRoomName, readRoomPlayback]);

  useEffect(() => {
    if (activeRoomName) return;
    if (!roomPlaybackActive) return;

    setRoomPlaybackActive(false);
    localStorage.setItem(
      ROOM_PLAYBACK_KEY,
      JSON.stringify({
        playing: false,
        roomName: "",
        updatedAt: Date.now()
      })
    );
    window.dispatchEvent(new Event(ROOM_PLAYBACK_EVENT));
  }, [activeRoomName, roomPlaybackActive]);

  useEffect(() => {
    if (isInRoom || shouldBlockLocalPlayer) {
      setIsPlaying(false);
      return;
    }

    if (!currentSong) {
      setIsPlaying(false);
    }
  }, [isInRoom, currentSong, shouldBlockLocalPlayer]);

  useEffect(() => {
    if (isInRoom || shouldBlockLocalPlayer) return;
    const shouldResumeHome = localStorage.getItem(RESUME_HOME_PLAYBACK_KEY) === "1";
    if (!shouldResumeHome) return;

    if (currentSong && isPlayableSong(currentSong)) {
      setIsPlaying(true);
      localStorage.removeItem(RESUME_HOME_PLAYBACK_KEY);
      return;
    }

    const fallbackSong = songs.find(isPlayableSong);
    if (!fallbackSong) return;

    setCurrentSong(fallbackSong);
    setIsPlaying(true);
    localStorage.removeItem(RESUME_HOME_PLAYBACK_KEY);
  }, [isInRoom, shouldBlockLocalPlayer, currentSong, songs]);

  useEffect(() => {
    if (currentSong) {
      localStorage.setItem("globalCurrentSong", JSON.stringify(currentSong));
    } else {
      localStorage.removeItem("globalCurrentSong");
    }
  }, [currentSong]);

  useEffect(() => {
    if (!currentSong) return;
    if (isPlayableSong(currentSong)) return;
    setCurrentSong(null);
    setIsPlaying(false);
  }, [currentSong]);

  const fetchYouTubeBatch = useCallback(async (requestCount = LOAD_MORE_YT_REQUESTS) => {
    const cursors = youtubeCursorRef.current;
    if (!Array.isArray(cursors) || cursors.length === 0) {
      return { songs: [], hasMore: false };
    }

    const activeCursors = cursors
      .filter((cursor) => !cursor.exhausted)
      .slice(0, Math.max(1, requestCount));

    if (activeCursors.length === 0) {
      return { songs: [], hasMore: false };
    }

    const results = await Promise.all(
      activeCursors.map(async (cursor) => {
        try {
          const params = new URLSearchParams({
            q: cursor.query,
            maxResults: String(YT_PAGE_SIZE)
          });

          if (cursor.pageToken) {
            params.set("pageToken", cursor.pageToken);
          }

          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), YT_REQUEST_TIMEOUT_MS);
          const response = await fetch(`${API_BASE}/youtube/library?${params.toString()}`, {
            cache: "no-store",
            signal: controller.signal
          }).finally(() => clearTimeout(timeoutId));

          if (!response.ok) {
            return { cursor, items: [], nextPageToken: "", failed: true };
          }

          const payload = await response.json().catch(() => ({}));
          const upstreamError = String(payload?.error || "").trim();
          if (upstreamError) {
            return { cursor, items: [], nextPageToken: "", failed: true };
          }
          const items = Array.isArray(payload)
            ? payload
            : (Array.isArray(payload?.items) ? payload.items : []);
          const nextPageToken = String(payload?.nextPageToken || "").trim();

          return { cursor, items, nextPageToken, failed: false };
        } catch {
          return { cursor, items: [], nextPageToken: "", failed: true };
        }
      })
    );

    results.forEach(({ cursor, nextPageToken, failed }) => {
      if (failed) {
        const failCount = Number(cursor.failCount || 0) + 1;
        cursor.failCount = failCount;
        cursor.exhausted = failCount >= 4;
        return;
      }

      cursor.failCount = 0;
      cursor.pageToken = nextPageToken;
      cursor.exhausted = !nextPageToken;
    });

    const songs = results.flatMap((result) =>
      Array.isArray(result.items) ? result.items : []
    );
    const hasMore = cursors.some((cursor) => !cursor.exhausted);

    return { songs, hasMore };
  }, []);

  const loadMoreSongs = useCallback(async () => {
    if (!canLoadMoreSongs || isLoadingMoreSongs || fetchInFlightRef.current) return;

    fetchInFlightRef.current = true;
    setIsLoadingMoreSongs(true);

    try {
      const nextBatch = await fetchYouTubeBatch(LOAD_MORE_YT_REQUESTS);
      const nextSongs = Array.isArray(nextBatch?.songs) ? nextBatch.songs : [];

      if (nextSongs.length > 0) {
        setSongs((prev) => {
          const merged = mergeUniqueSongs(prev, nextSongs);
          songsRef.current = merged;
          writeYouTubeSongCache(merged);
          return merged;
        });
      }

      setCanLoadMoreSongs(!!nextBatch?.hasMore);
    } catch (err) {
      console.error("Load more YouTube songs error:", err);
      setCanLoadMoreSongs(false);
    } finally {
      fetchInFlightRef.current = false;
      setIsLoadingMoreSongs(false);
    }
  }, [canLoadMoreSongs, isLoadingMoreSongs, fetchYouTubeBatch]);

  const bootstrapSongs = useCallback(async (searchQuery = "") => {
    // Only reset cursors if NOT doing a search; if searching, preserve the search cursors
    if (!searchQuery) {
      youtubeCursorRef.current = buildYouTubeCursors();
    }
    fetchInFlightRef.current = false;
    setCanLoadMoreSongs(false);
    setIsLoadingMoreSongs(true);
    let cancelled = false;

    try {
      // Fetch more results in parallel for searches to get results faster
      const requestCount = searchQuery ? 4 : INITIAL_YT_REQUESTS;
      const youtubeBatch = await fetchYouTubeBatch(requestCount);
      const ytList = Array.isArray(youtubeBatch?.songs) ? youtubeBatch.songs : [];
      let merged = mergeUniqueSongs([], ytList);

      if (merged.length === 0) {
        merged = mergeUniqueSongs([], readYouTubeSongCache());
      }

      if (cancelled) return;

      songsRef.current = merged;
      setSongs(merged);
      if (merged.length > 0) {
        writeYouTubeSongCache(merged);
      }
      setCanLoadMoreSongs(!!youtubeBatch?.hasMore);
    } catch (err) {
      console.error("Song fetch error:", err);
      if (!cancelled) {
        const cachedSongs = mergeUniqueSongs([], readYouTubeSongCache());
        songsRef.current = cachedSongs;
        setSongs(cachedSongs);
        setCanLoadMoreSongs(false);
      }
    } finally {
      if (!cancelled) {
        setIsLoadingMoreSongs(false);
      }
    }

    return () => {
      cancelled = true;
    };
  }, [fetchYouTubeBatch, readYouTubeSongCache]);

  useEffect(() => {
    if (!user) return;
    const cleanup = bootstrapSongs();
    return () => {
      if (typeof cleanup === "function") cleanup();
    };
  }, [user, bootstrapSongs]);

  useEffect(() => {
    setFilteredSongs(filterSongsByQuery(songs, searchQuery));
  }, [songs, searchQuery]);

  const handleSongSelect = (song) => {
    if (!song) return;
    if (!isPlayableSong(song)) return;
    if (shouldBlockLocalPlayer) return;
    setCurrentSong(song);
    setIsPlaying(true);
  };

  const handleSearch = (query) => {
    const next = query || "";
    setSearchQuery(next);

    // Debounce search to avoid excessive requests while user is typing
    if (debounceSearchRef.current) {
      clearTimeout(debounceSearchRef.current);
    }

    debounceSearchRef.current = setTimeout(() => {
      // Reset discovery cursors to the search query so we fetch matching songs.
      youtubeCursorRef.current = buildYouTubeCursors(next);
      songsRef.current = [];
      setSongs([]);
      setFilteredSongs([]);
      setCanLoadMoreSongs(true);
      setIsLoadingMoreSongs(false);
      // Pass searchQuery to bootstrapSongs to preserve search cursors
      bootstrapSongs(next);
      debounceSearchRef.current = null;
    }, 300); // Wait 300ms after user stops typing before searching
  };

  const setPlayingSafely = useCallback(
    (next) => {
      if (shouldBlockLocalPlayer) return;
      setIsPlaying(next);
    },
    [shouldBlockLocalPlayer]
  );

  const togglePlay = () => {
    if (!currentSong) return;
    if (shouldBlockLocalPlayer) {
      setIsPlaying(false);
      return;
    }
    setIsPlaying((p) => !p);
  };

  const nextSong = () => {
    if (!filteredSongs.length || !currentSong || shouldBlockLocalPlayer) return;

    const playableSongs = filteredSongs.filter(isPlayableSong);
    if (!playableSongs.length) return;

    const currentKey = getSongKey(currentSong);
    const index = playableSongs.findIndex((s) => getSongKey(s) === currentKey);
    const next = index === -1
      ? playableSongs[0]
      : playableSongs[(index + 1) % playableSongs.length];
    setCurrentSong(next);
    setIsPlaying(true);
  };

  const prevSong = () => {
    if (!filteredSongs.length || !currentSong || shouldBlockLocalPlayer) return;

    const playableSongs = filteredSongs.filter(isPlayableSong);
    if (!playableSongs.length) return;

    const currentKey = getSongKey(currentSong);
    const index = playableSongs.findIndex((s) => getSongKey(s) === currentKey);
    const prev = index === -1
      ? playableSongs[playableSongs.length - 1]
      : playableSongs[(index - 1 + playableSongs.length) % playableSongs.length];
    setCurrentSong(prev);
    setIsPlaying(true);
  };

  return (
    <div className="app-layout">
      <Notification message={notification} />

      {user && <Sidebar />}

      <div className="main-content">
        {user && (
          <TopBar
            user={user}
            setUser={setUser}
            onSearch={handleSearch}
            searchQuery={searchQuery}
          />
        )}

        <Routes>
          <Route path="/login" element={<Login setUser={setUser} />} />
          <Route path="/signup" element={<Signup setUser={setUser} />} />

          {user ? (
            <>
              <Route
                path="/"
                element={
                  <Home
                    songs={filteredSongs}
                    currentSong={currentSong}
                    isPlaying={isPlaying}
                    onSongSelect={handleSongSelect}
                    setPlaying={setPlayingSafely}
                    showNotification={showNotification}
                    onLoadMoreSongs={loadMoreSongs}
                    canLoadMoreSongs={canLoadMoreSongs}
                    isLoadingMoreSongs={isLoadingMoreSongs}
                  />
                }
              />

              <Route
                path="/music"
                element={
                  <Music
                    songs={filteredSongs}
                    currentSong={currentSong}
                    isPlaying={isPlaying}
                    onSongSelect={handleSongSelect}
                    setPlaying={setPlayingSafely}
                    showNotification={showNotification}
                    onLoadMoreSongs={loadMoreSongs}
                    canLoadMoreSongs={canLoadMoreSongs}
                    isLoadingMoreSongs={isLoadingMoreSongs}
                  />
                }
              />

              <Route path="/albums" element={<Albums />} />
              <Route
                path="/albums/:id"
                element={<AlbumDetails onSongSelect={handleSongSelect} />}
              />

              <Route path="/playlists" element={<Playlists />} />

              <Route
                path="/playlist/:id"
                element={
                  <PlaylistDetails
                    onSongSelect={handleSongSelect}
                    songs={songs}
                  />
                }
              />

              <Route
                path="/favorites"
                element={
                  <Favorites
                    songs={songs}
                    currentSong={currentSong}
                    isPlaying={isPlaying}
                    onSongSelect={handleSongSelect}
                    setPlaying={setPlayingSafely}
                  />
                }
              />

              <Route path="/room" element={<RoomEntry />} />
              <Route
                path="/room/:roomName/:roomId"
                element={<RoomView showNotification={showNotification} />}
              />
              <Route
                path="/room/:roomName"
                element={<RoomView showNotification={showNotification} />}
              />

              <Route path="/profile" element={<Profile />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </>
          ) : (
            <Route path="*" element={<Navigate to="/login" />} />
          )}
        </Routes>
      </div>

      {user && activeRoomName && (
        <RoomPlayer
          roomName={activeRoomName}
          canControl={canControlActiveRoom}
          actorName={activeActorName}
          userName={activeActorName}
          autoJoin
          showIdleState={false}
        />
      )}

      {user && !shouldBlockLocalPlayer && (
        <Player
          song={currentSong}
          isPlaying={isPlaying}
          onToggle={togglePlay}
          onNext={nextSong}
          onPrev={prevSong}
        />
      )}
    </div>
  );
};

export default App;
