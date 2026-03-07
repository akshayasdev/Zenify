const API_ROOT = String(import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");
const API_BASE = API_ROOT.endsWith("/api") ? API_ROOT : `${API_ROOT}/api`;
const REQUEST_TIMEOUT_MS = 12000;

const requestJson = async (url, options, fallbackMessage) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let res;
  try {
    res = await fetch(url, {
      ...options,
      signal: controller.signal
    });
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error("Server timeout. Check backend and MongoDB connection.");
    }
    throw new Error("Server not reachable");
  } finally {
    clearTimeout(timeout);
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || fallbackMessage);
  }

  return res.json();
};

/* =========================
   GET ALL PLAYLISTS
========================= */
export const getPlaylists = async () => {
  return requestJson(`${API_BASE}/playlists`, undefined, "Failed to fetch playlists");
};

/* =========================
   GET PLAYLIST BY ID
========================= */
export const getPlaylistById = async (id) => {
  return requestJson(`${API_BASE}/playlists/${id}`, undefined, "Failed to fetch playlist");
};

/* =========================
   CREATE PLAYLIST
========================= */
export const createPlaylist = async (name) => {
  return requestJson(`${API_BASE}/playlists`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name })
  }, "Failed to create playlist");
};

/* =========================
   ADD SONG TO PLAYLIST
========================= */
export const addSongToPlaylist = async (playlistId, songId, song = null) => {
  const body = {};
  if (songId) body.songId = songId;
  if (song) body.song = song;

  return requestJson(`${API_BASE}/playlists/${playlistId}/add-song`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  }, "Failed to add song");
};

/* =========================
   REMOVE SONG FROM PLAYLIST
========================= */
export const removeSongFromPlaylist = async (playlistId, songId) => {
  return requestJson(`${API_BASE}/playlists/${playlistId}/remove-song`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ songId })
  }, "Failed to remove song");
};
