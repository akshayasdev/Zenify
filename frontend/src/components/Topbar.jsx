import { useState, useRef, useEffect, useContext } from "react";
import { User, LogOut, Search, Bell, Palette } from "lucide-react";
import { NavLink, useNavigate } from "react-router-dom";
import socket from "../socket";
import { ThemeContext } from "../context/ThemeContext";
import {
  loadNotifications,
  markAllNotificationsRead,
  pushNotification,
  deleteNotification
} from "../utils/notifications";
import "../styles/topbar.css";

const NOTIFICATION_STORAGE_KEY = "zenify_notifications";

const TopBar = ({ user, setUser, onSearch, searchQuery = "" }) => {
  const themeContext = useContext(ThemeContext);
  const [open, setOpen] = useState(false);
  const [showNotif, setShowNotif] = useState(false);
  const [notifications, setNotifications] = useState(() => loadNotifications());

  const menuRef = useRef(null);
  const notifRef = useRef(null);
  const navigate = useNavigate();

  /* =========================
     SOCKET NOTIFICATIONS
  ========================= */
  useEffect(() => {
    socket.on("system-message", (msg) => {
      pushNotification(msg.text);
      setNotifications(loadNotifications());
    });

    return () => socket.off("system-message");
  }, []);

  useEffect(() => {
    const refresh = () => setNotifications(loadNotifications());
    const onStorage = (event) => {
      if (event?.key && event.key !== NOTIFICATION_STORAGE_KEY) return;
      refresh();
    };

    window.addEventListener("notifications-updated", refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("notifications-updated", refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  /* =========================
     CLOSE DROPDOWNS ON OUTSIDE CLICK
  ========================= */
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target) &&
        notifRef.current &&
        !notifRef.current.contains(e.target)
      ) {
        setOpen(false);
        setShowNotif(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () =>
      document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  /* =========================
     LOGOUT
  ========================= */
  const logout = () => {
    localStorage.clear();
    setUser(null);
    navigate("/login");
  };

  const avatarLetter = user?.name?.charAt(0)?.toUpperCase() || "U";
  const unreadCount = notifications.filter((item) => !item.read).length;
  const activeTheme = themeContext?.activeTheme;
  const cycleTheme = themeContext?.cycleTheme;

  return (
    <div className="topbar">
      {/* =========================
          LEFT SECTION
      ========================= */}
      <div className="topbar-left">
        <NavLink to="/" end className={({ isActive }) => `pill-link ${isActive ? "active" : ""}`}>
          All
        </NavLink>

        <NavLink to="/music" className={({ isActive }) => `pill-link ${isActive ? "active" : ""}`}>
          Music
        </NavLink>


        <NavLink to="/albums" className={({ isActive }) => `pill-link ${isActive ? "active" : ""}`}>
          Albums
        </NavLink>

        {/* SEARCH */}
        <div className="search-wrapper" style={{ flex: 1 }}>
          <Search size={16} className="search-icon" />
          <input
            className="search-input"
            placeholder="Search songs or artists..."
            value={searchQuery}
            onChange={(e) => onSearch?.(e.target.value)}
          />
        </div>
      </div>

      {/* =========================
          RIGHT SECTION
      ========================= */}
      <div className="topbar-right">
        {/* 🔔 NOTIFICATION BELL */}
        <div className="notif-wrapper" ref={notifRef}>
          <button
            className="notif-btn"
            onClick={() => {
              const nextOpen = !showNotif;
              setShowNotif(nextOpen);
              if (nextOpen) {
                markAllNotificationsRead();
              }
            }}
          >
            <Bell size={18} />
            {unreadCount > 0 && (
              <span className="notif-dot">
                {unreadCount}
              </span>
            )}
          </button>

          {showNotif && (
            <div className="notif-dropdown">
              <h4>Notifications</h4>
              {notifications.length === 0 ? (
                <p className="notif-empty">No notifications</p>
              ) : (
                notifications.map((n) => {
                  const time = new Date(n.time);
                  const now = new Date();
                  const diffMs = now - time;
                  const diffMins = Math.floor(diffMs / 60000);
                  const timeAgo = diffMins < 1 ? "just now" : diffMins === 1 ? "1m ago" : `${diffMins}m ago`;

                  return (
                    <div
                      key={n.id}
                      className="notif-item"
                      onClick={() => {
                        // Auto-delete on view
                        deleteNotification(n.id);
                        setNotifications(loadNotifications());
                      }}
                    >
                      <div className="notif-text">
                        <p>{n.text}</p>
                        <span className="notif-time">{timeAgo}</span>
                      </div>
                      <button
                        className="notif-close"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteNotification(n.id);
                          setNotifications(loadNotifications());
                        }}
                        title="Delete notification"
                      >
                        ✕
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* 👤 USER MENU */}
        {typeof cycleTheme === "function" && (
          <button
            className="topbar-theme-btn"
            onClick={cycleTheme}
            aria-label="Toggle theme"
            title={`Theme: ${activeTheme?.label || "Midnight"} (click for next)`}
          >
            <Palette size={18} />
          </button>
        )}

        <div className="user-menu" ref={menuRef}>
          <div
            className="user-badge"
            onClick={() => setOpen((prev) => !prev)}
          >
            <div className="avatar">
              {avatarLetter}
              <span className="online-dot" />
            </div>
            <span className="username">{user?.name}</span>
          </div>

          {open && (
            <div className="dropdown">
              <button onClick={() => navigate("/profile")}>
                <User size={14} />
                Profile
              </button>

              <button onClick={logout}>
                <LogOut size={14} />
                Logout
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default TopBar;
