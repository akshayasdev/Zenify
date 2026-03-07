import { useEffect, useState } from "react";
import { getUserSettings, updateUserSettings, exportUserData, getUserSessions, deleteAccount } from "../api/userApi";
import { pushNotification } from "../utils/notifications";
import "../styles/privacy.css";

const Privacy = () => {
  const [settings, setSettings] = useState({
    showActivity: false,
    adPersonalization: true,
    dataSharing: false
  });
  const [loaded, setLoaded] = useState(false);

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
    <div className="privacy-page">
      <div className="privacy-hero">
        <p className="privacy-kicker">Security and Data</p>
        <h2>Privacy</h2>
        <p className="privacy-subtitle">
          Control how your activity and personal data are used.
        </p>
      </div>

      <div className="privacy-grid">
        <section className="privacy-card">
          <h3>Privacy Controls</h3>

          <div className="privacy-row">
            <div>
              <div className="privacy-label">Show listening activity</div>
              <div className="privacy-help">Allow others to see your recently played songs.</div>
            </div>
            <button
              className={`privacy-toggle ${settings.showActivity ? "on" : ""}`}
              onClick={() => persistToggle("showActivity")}
              disabled={!loaded}
            >
              <span />
            </button>
          </div>

          <div className="privacy-row">
            <div>
              <div className="privacy-label">Personalized ads</div>
              <div className="privacy-help">Use preferences to show relevant recommendations.</div>
            </div>
            <button
              className={`privacy-toggle ${settings.adPersonalization ? "on" : ""}`}
              onClick={() => persistToggle("adPersonalization")}
              disabled={!loaded}
            >
              <span />
            </button>
          </div>

          <div className="privacy-row">
            <div>
              <div className="privacy-label">Share usage analytics</div>
              <div className="privacy-help">Help improve the app with anonymous diagnostics.</div>
            </div>
            <button
              className={`privacy-toggle ${settings.dataSharing ? "on" : ""}`}
              onClick={() => persistToggle("dataSharing")}
              disabled={!loaded}
            >
              <span />
            </button>
          </div>
        </section>

        <section className="privacy-card">
          <h3>Data and Permissions</h3>

          <div className="privacy-info">
            <p>Manage account data requests, session activity, and connected devices.</p>
          </div>

          <button
            className="privacy-action"
            disabled={!loaded}
            onClick={async () => {
              try {
                const data = await exportUserData();
                const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `zen-data-${data.user?._id || "account"}.json`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                URL.revokeObjectURL(url);
                pushNotification("Your data download has started.");
              } catch (err) {
                pushNotification(err.message || "Failed to export data");
              }
            }}
          >
            Download My Data
          </button>

          <button
            className="privacy-action secondary"
            disabled={!loaded}
            onClick={async () => {
              try {
                const sessions = await getUserSessions();
                // Quick display for sessions
                alert(JSON.stringify(sessions, null, 2));
              } catch (err) {
                pushNotification(err.message || "Failed to load sessions");
              }
            }}
          >
            View Active Sessions
          </button>

          <button
            className="privacy-action danger"
            disabled={!loaded}
            onClick={async () => {
              const ok = window.confirm(
                "Are you sure you want to delete your account and all associated data? This action cannot be undone."
              );
              if (!ok) return;
              try {
                await deleteAccount();
                localStorage.removeItem("token");
                localStorage.removeItem("user");
                window.dispatchEvent(new Event("user-updated"));
                pushNotification("Your account was deleted.");
                window.location.href = "/login";
              } catch (err) {
                pushNotification(err.message || "Failed to delete account");
              }
            }}
          >
            Delete Account Data
          </button>
        </section>
      </div>
    </div>
  );
};

export default Privacy;
