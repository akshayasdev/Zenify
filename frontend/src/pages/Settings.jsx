import { useContext, useEffect, useState } from "react";
import { getUserSettings, updateUserSettings } from "../api/userApi";
import { ThemeContext } from "../context/ThemeContext";
import "../styles/settings.css";

const Settings = () => {
  const themeContext = useContext(ThemeContext);
  const themes = Array.isArray(themeContext?.themes) ? themeContext.themes : [];
  const activeThemeId = themeContext?.theme || "dark";

  const [settings, setSettings] = useState({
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
  });
  const [loaded, setLoaded] = useState(false);
  const [showEmailPrefs, setShowEmailPrefs] = useState(false);

  useEffect(() => {
    getUserSettings()
      .then((data) => {
        setSettings((prev) => ({ ...prev, ...data }));
      })
      .finally(() => setLoaded(true));
  }, []);

  const persistToggle = (key) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      updateUserSettings({ [key]: next[key] }).catch(() => {});
      return next;
    });
  };

  return (
    <div className="settings-page">
      <div className="settings-hero">
        <p className="settings-kicker">Preferences</p>
        <h2>Settings</h2>
        <p className="settings-subtitle">
          Manage playback, privacy, and account behavior.
        </p>
      </div>

      <div className="settings-grid">
        <section className="settings-card">
          <h3>Playback</h3>
          <div className="settings-row">
            <div>
              <div className="settings-label">Autoplay next song</div>
              <div className="settings-help">Keep music playing continuously.</div>
            </div>
            <button
              className={`settings-toggle ${settings.autoplay ? "on" : ""}`}
              onClick={() => persistToggle("autoplay")}
              disabled={!loaded}
            >
              <span />
            </button>
          </div>
          <div className="settings-row">
            <div>
              <div className="settings-label">Crossfade tracks</div>
              <div className="settings-help">Blend songs when switching.</div>
            </div>
            <button
              className={`settings-toggle ${settings.crossfade ? "on" : ""}`}
              onClick={() => persistToggle("crossfade")}
              disabled={!loaded}
            >
              <span />
            </button>
          </div>
          <div className="settings-row">
            <div>
              <div className="settings-label">High quality audio</div>
              <div className="settings-help">Use more data for better sound.</div>
            </div>
            <button
              className={`settings-toggle ${settings.highQuality ? "on" : ""}`}
              onClick={() => persistToggle("highQuality")}
              disabled={!loaded}
            >
              <span />
            </button>
          </div>
        </section>

        <section className="settings-card">
          <h3>Privacy</h3>
          <div className="settings-row">
            <div>
              <div className="settings-label">Private session</div>
              <div className="settings-help">Hide your activity from others.</div>
            </div>
            <button
              className={`settings-toggle ${settings.privateSession ? "on" : ""}`}
              onClick={() => persistToggle("privateSession")}
              disabled={!loaded}
            >
              <span />
            </button>
          </div>
          <div className="settings-row">
            <div>
              <div className="settings-label">App notifications</div>
              <div className="settings-help">Get updates for room and songs.</div>
            </div>
            <button
              className={`settings-toggle ${settings.notifications ? "on" : ""}`}
              onClick={() => persistToggle("notifications")}
              disabled={!loaded}
            >
              <span />
            </button>
          </div>
        </section>

        <section className="settings-card">
          <h3>Account</h3>
          <div className="settings-row static">
            <div>
              <div className="settings-label">Email preferences</div>
              <div className="settings-help">Control marketing and updates.</div>
            </div>
            <button
              className="settings-action"
              onClick={() => setShowEmailPrefs((v) => !v)}
              disabled={!loaded}
            >
              Update
            </button>
          </div>
          {showEmailPrefs && (
            <div className="settings-subpanel email-prefs">
              <div className="settings-row">
                <div>
                  <div className="settings-label">Product updates</div>
                  <div className="settings-help">Feature announcements and app tips.</div>
                </div>
                <button
                  className={`settings-toggle ${settings.emailProductUpdates ? "on" : ""}`}
                  onClick={() => persistToggle("emailProductUpdates")}
                  disabled={!loaded}
                >
                  <span />
                </button>
              </div>
              <div className="settings-row">
                <div>
                  <div className="settings-label">Marketing emails</div>
                  <div className="settings-help">Promotions and personalized offers.</div>
                </div>
                <button
                  className={`settings-toggle ${settings.emailMarketing ? "on" : ""}`}
                  onClick={() => persistToggle("emailMarketing")}
                  disabled={!loaded}
                >
                  <span />
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="settings-card">
          <h3>Appearance</h3>
          <p className="settings-help settings-theme-help">
            Pick the app theme you prefer. Your choice is saved automatically.
          </p>
          <div className="theme-picker-grid">
            {themes.map((option) => {
              const selected = option.id === activeThemeId;
              return (
                <button
                  key={option.id}
                  className={`theme-chip ${selected ? "active" : ""}`}
                  data-theme={option.id}
                  onClick={() => themeContext?.setTheme?.(option.id)}
                >
                  <span className="theme-dot" />
                  <span className="theme-chip-text">
                    <strong>{option.label}</strong>
                    <small>{option.description}</small>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};

export default Settings;
