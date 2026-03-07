import { NavLink } from "react-router-dom";
import {
  Home,
  ListMusic,
  Heart,
  Users,
  Settings,
  Shield,
  Palette
} from "lucide-react";
import { useContext } from "react";
import { ThemeContext } from "../context/ThemeContext";
import "../styles/sidebar.css";

const Sidebar = () => {
  const themeContext = useContext(ThemeContext);

  // Safety check (prevents crash)
  if (!themeContext) return null;

  const { activeTheme, cycleTheme } = themeContext;
  const activeRoom = localStorage.getItem("roomSession");
  const activeRoomId = String(localStorage.getItem("roomSessionId") || "").trim();
  const roomLink = activeRoom
    ? (activeRoomId ? `/room/${activeRoom}/${activeRoomId}` : `/room/${activeRoom}`)
    : "/room";

  return (
    <aside className="sidebar">
      {/* LOGO */}
      <h2 className="logo">🎧 Zenify</h2>

      {/* MENU */}
      <nav className="sidebar-menu">
        <NavLink to="/" className="sidebar-link">
          <Home size={18} />
          <span>Home</span>
        </NavLink>

        <NavLink to="/playlists" className="sidebar-link">
          <ListMusic size={18} />
          <span>Playlists</span>
        </NavLink>

        <NavLink to="/favorites" className="sidebar-link">
          <Heart size={18} />
          <span>Favourites</span>
        </NavLink>

        <a
          href={roomLink}
          className="sidebar-link"
          target="_blank"
          rel="noopener noreferrer"
          title="Open room in new tab"
        >
          <Users size={18} />
          <span>Room</span>
        </a>

        <NavLink to="/settings" className="sidebar-link">
          <Settings size={18} />
          <span>Settings</span>
        </NavLink>

        <NavLink to="/privacy" className="sidebar-link">
          <Shield size={18} />
          <span>Privacy</span>
        </NavLink>
      </nav>

      {/* THEME TOGGLE */}
      <div className="sidebar-theme">
        <button
          className="theme-btn"
          onClick={cycleTheme}
          title={`Theme: ${activeTheme?.label || "Midnight"} (click for next)`}
        >
          <Palette size={18} />
          <span>
            Theme: {activeTheme?.label || "Midnight"}
          </span>
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;
