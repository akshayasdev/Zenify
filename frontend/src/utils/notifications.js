const STORAGE_KEY = "zenify_notifications";

export const loadNotifications = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const saveNotifications = (items) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  window.dispatchEvent(new Event("notifications-updated"));
};

export const pushNotification = (text) => {
  const next = [
    {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      text,
      time: new Date().toISOString(),
      read: false
    },
    ...loadNotifications()
  ];
  saveNotifications(next);
};

export const markAllNotificationsRead = () => {
  const next = loadNotifications().map((item) => ({ ...item, read: true }));
  saveNotifications(next);
};

export const clearNotifications = () => {
  saveNotifications([]);
};

export const deleteNotification = (id) => {
  const next = loadNotifications().filter((item) => item.id !== id);
  saveNotifications(next);
};
