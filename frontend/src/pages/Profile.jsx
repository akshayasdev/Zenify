import "../styles/profile.css";
import { useEffect, useState } from "react";
import { getCurrentUser, updateCurrentUser } from "../api/userApi";

const Profile = () => {
  const [user, setUser] = useState(() => JSON.parse(localStorage.getItem("user")));
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user?.name || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    getCurrentUser()
      .then((data) => {
        setUser(data);
        setName(data.name || "");
        localStorage.setItem("user", JSON.stringify(data));
      })
      .catch(() => {});
  }, []);

  if (!user) return null;

  const initials = (user.name || "U")
    .split(" ")
    .map((part) => part.charAt(0).toUpperCase())
    .join("")
    .slice(0, 2);

  return (
    <div className="profile-page">
      <div className="profile-hero">
        <div className="profile-avatar">{initials}</div>

        <div className="profile-hero-meta">
          <p className="profile-kicker">Profile</p>
          <h2>{user.name}</h2>
          <p className="profile-subtitle">Manage your account and listening identity.</p>
        </div>
      </div>

      <div className="profile-stats">
        <div className="profile-stat-card">
          <div className="profile-stat-value">{user.role || "User"}</div>
          <div className="profile-stat-label">Account Role</div>
        </div>
        <div className="profile-stat-card">
          <div className="profile-stat-value">Active</div>
          <div className="profile-stat-label">Profile Status</div>
        </div>
        <div className="profile-stat-card">
          <div className="profile-stat-value">Zenify</div>
          <div className="profile-stat-label">Platform</div>
        </div>
      </div>

      <div className="profile-grid">
        <section className="profile-card">
          <h3>Account Details</h3>

          <div className="profile-row">
            <span>Name</span>
            <strong>{user.name}</strong>
          </div>

          <div className="profile-row">
            <span>Email</span>
            <strong>{user.email}</strong>
          </div>

          <div className="profile-row">
            <span>Role</span>
            <strong>{user.role || "user"}</strong>
          </div>
        </section>

        <section className="profile-card">
          <h3>Personalization</h3>

          <div className="profile-tip">
            <p>Keep your profile updated for a cleaner room and playlist experience.</p>
          </div>

          {editing ? (
            <div className="profile-edit-wrap">
              <input
                className="profile-input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Display name"
              />
              {error && <p className="profile-error">{error}</p>}
              <button
                className="profile-action"
                disabled={saving}
                onClick={async () => {
                  const trimmedName = name.trim();
                  if (!trimmedName) {
                    setError("Name is required");
                    return;
                  }

                  try {
                    setSaving(true);
                    setError("");
                    const updated = await updateCurrentUser({ name: trimmedName });
                    setUser(updated);
                    localStorage.setItem("user", JSON.stringify(updated));
                    window.dispatchEvent(new Event("user-updated"));
                    setEditing(false);
                  } catch (err) {
                    setError(err.message || "Failed to update profile");
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                {saving ? "Saving..." : "Save Profile"}
              </button>
              <button
                className="profile-action secondary"
                onClick={() => {
                  setEditing(false);
                  setName(user.name || "");
                  setError("");
                }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <>
              <button className="profile-action" onClick={() => setEditing(true)}>
                Edit Profile
              </button>
              <button className="profile-action secondary">Manage Preferences</button>
            </>
          )}
        </section>
      </div>
    </div>
  );
};

export default Profile;
