const API_ROOT = String(import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");
const API_BASE = API_ROOT.endsWith("/api") ? API_ROOT : `${API_ROOT}/api`;
const API = `${API_BASE}/songs`;

export const getAllSongs = async () => {
  const res = await fetch(API);
  return res.json();
};
