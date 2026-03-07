const API_ROOT = String(import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");
const API_BASE = (API_ROOT.endsWith("/api") ? API_ROOT : `${API_ROOT}/api`) + "/user";

const getAuthToken = () => localStorage.getItem("token");

const authHeaders = () => {
  const token = getAuthToken();
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };
};

const parseResponse = async (res, fallback) => {
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    window.dispatchEvent(new Event("user-updated"));
    throw new Error("Session expired. Please login again.");
  }
  if (!res.ok) throw new Error(data.error || fallback);
  return data;
};

export const getCurrentUser = async () => {
  const res = await fetch(`${API_BASE}/me`, {
    headers: authHeaders()
  });
  return parseResponse(res, "Failed to fetch profile");
};

export const updateCurrentUser = async (payload) => {
  const res = await fetch(`${API_BASE}/me`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(payload)
  });
  return parseResponse(res, "Failed to update profile");
};

export const getUserSettings = async () => {
  const res = await fetch(`${API_BASE}/settings`, {
    headers: authHeaders()
  });
  return parseResponse(res, "Failed to fetch settings");
};

export const updateUserSettings = async (payload) => {
  const res = await fetch(`${API_BASE}/settings`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(payload)
  });
  return parseResponse(res, "Failed to update settings");
};

export const exportUserData = async () => {
  const res = await fetch(`${API_BASE}/export`, {
    headers: authHeaders()
  });
  return parseResponse(res, "Failed to export user data");
};

export const getUserSessions = async () => {
  const res = await fetch(`${API_BASE}/sessions`, {
    headers: authHeaders()
  });
  return parseResponse(res, "Failed to fetch sessions");
};

export const deleteAccount = async () => {
  const res = await fetch(`${API_BASE}/me`, {
    method: "DELETE",
    headers: authHeaders()
  });
  return parseResponse(res, "Failed to delete account");
};
