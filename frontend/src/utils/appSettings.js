const STORAGE_KEY = "zenify_app_settings";

const DEFAULT_SETTINGS = {
  autoplay: true,
  crossfade: false,
  highQuality: true,
  privateSession: false,
  notifications: true,
  showActivity: false,
  adPersonalization: true,
  dataSharing: false,
  plan: "free",
  emailMarketing: true,
  emailProductUpdates: true
};

export const loadAppSettings = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return { ...DEFAULT_SETTINGS };
    }

    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
};

export const saveAppSettings = (settings) => {
  const next = { ...DEFAULT_SETTINGS, ...settings };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
};

export const APP_SETTINGS_STORAGE_KEY = STORAGE_KEY;
