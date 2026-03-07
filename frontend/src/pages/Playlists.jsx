import { useEffect, useState } from "react";
import { createPlaylist, getPlaylists } from "../api/playlistApi";
import { useNavigate } from "react-router-dom";
import "../styles/playlists.css";

const Playlists = () => {
  const [playlists, setPlaylists] = useState([]);
  const [name, setName] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  const loadPlaylists = async () => {
    try {
      const playlistData = await getPlaylists();
      setPlaylists(Array.isArray(playlistData) ? playlistData : []);
    } catch (err) {
      setError(err.message || "Unable to load playlists");
    }
  };

  useEffect(() => {
    loadPlaylists();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    const trimmedName = name.trim();

    if (!trimmedName) {
      setError("Playlist name is required");
      return;
    }

    try {
      setIsSaving(true);
      setError("");
      await createPlaylist(trimmedName);
      await loadPlaylists();
      setName("");
    } catch (err) {
      setError(err.message || "Failed to create playlist");
    } finally {
      setIsSaving(false);
    }
  };



  return (
    <div className="playlists-page spotify-playlists-page">
      <div className="playlists-header">
        <h2>Your Playlists</h2>
        <p>Create and manage your playlists</p>
      </div>

      <div className="playlist-create-wrap">
        <div className="create-playlist-card">
          <div className="create-kicker">Build New Mix</div>
          <form className="playlist-create-form" onSubmit={handleCreate}>
            <input
              type="text"
              placeholder="Create new playlist"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button type="submit" disabled={isSaving}>
              {isSaving ? "Creating..." : "Create"}
            </button>
          </form>
        </div>
      </div>

      {error && <p className="playlist-error">{error}</p>}

      <div className="playlist-list-title">Your Created Playlists</div>
      {playlists.length === 0 && (
        <p className="playlist-empty">No playlists yet. Create one to get started.</p>
      )}

      {playlists.map((playlist) => (
        <div
          key={playlist._id}
          className="playlist-card"
          onClick={() => navigate(`/playlist/${playlist._id}`)}
        >
          <div className="playlist-card-content">
            <div className="playlist-name">{playlist.name}</div>
            <div className="playlist-count">{playlist.songs?.length || 0} songs</div>
          </div>

        </div>
      ))}
    </div>
  );
};

export default Playlists;
