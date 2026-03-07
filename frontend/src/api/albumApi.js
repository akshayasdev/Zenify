const API_ROOT = String(import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");
const API_BASE = (API_ROOT.endsWith("/api") ? API_ROOT : `${API_ROOT}/api`) + "/albums";

const parseResponse = async (res, fallback) => {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || fallback);
  return data;
};

export const getAlbums = async () => {
  const res = await fetch(API_BASE);
  return parseResponse(res, "Failed to fetch albums");
};

export const bootstrapMovieAlbums = async () => {
  const res = await fetch(`${API_BASE}/bootstrap-movies`, {
    method: "POST"
  });
  return parseResponse(res, "Failed to bootstrap movie albums");
};

export const createAlbum = async (payload) => {
  const res = await fetch(API_BASE, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  return parseResponse(res, "Failed to create album");
};

export const getAlbumById = async (id) => {
  const res = await fetch(`${API_BASE}/${id}`);
  return parseResponse(res, "Failed to fetch album");
};

export const addSongToAlbum = async (albumId, songId) => {
  const res = await fetch(`${API_BASE}/${albumId}/add-song`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ songId })
  });
  return parseResponse(res, "Failed to add song to album");
};

export const removeSongFromAlbum = async (albumId, songId) => {
  const res = await fetch(`${API_BASE}/${albumId}/remove-song`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ songId })
  });
  return parseResponse(res, "Failed to remove song from album");
};
