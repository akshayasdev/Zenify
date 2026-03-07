import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { bootstrapMovieAlbums, createAlbum, getAlbums } from "../api/albumApi";
import "../styles/albums.css";

const Albums = () => {
  const navigate = useNavigate();
  const [albums, setAlbums] = useState([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "",
    artist: "",
    year: "",
    coverUrl: ""
  });

  const loadAlbums = async () => {
    try {
      await bootstrapMovieAlbums().catch(() => null);
      const data = await getAlbums();
      setAlbums(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.message || "Failed to load albums");
    }
  };

  useEffect(() => {
    loadAlbums();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();

    const payload = {
      name: form.name.trim(),
      artist: form.artist.trim(),
      year: form.year ? Number(form.year) : null,
      coverUrl: form.coverUrl.trim()
    };

    if (!payload.name || !payload.artist) {
      setError("Album name and artist are required");
      return;
    }

    try {
      setSaving(true);
      setError("");
      const created = await createAlbum(payload);
      setAlbums((prev) => [created, ...prev]);
      setForm({ name: "", artist: "", year: "", coverUrl: "" });
    } catch (err) {
      setError(err.message || "Failed to create album");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="albums-page">
      <div className="albums-header">
        <h2>Albums</h2>
        <p>Create and organize real albums</p>
      </div>

      <form className="albums-form" onSubmit={handleCreate}>
        <input
          placeholder="Album name"
          value={form.name}
          onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
        />
        <input
          placeholder="Artist"
          value={form.artist}
          onChange={(e) => setForm((prev) => ({ ...prev, artist: e.target.value }))}
        />
        <input
          placeholder="Year"
          type="number"
          value={form.year}
          onChange={(e) => setForm((prev) => ({ ...prev, year: e.target.value }))}
        />
        <input
          placeholder="Cover URL"
          value={form.coverUrl}
          onChange={(e) => setForm((prev) => ({ ...prev, coverUrl: e.target.value }))}
        />
        <button type="submit" disabled={saving}>{saving ? "Creating..." : "Create Album"}</button>
      </form>

      {error && <p className="albums-error">{error}</p>}

      <div className="albums-grid">
        {albums.length === 0 && <p className="albums-empty">No albums yet.</p>}
        {albums.map((album) => (
          <div
            key={album._id}
            className="album-card"
            onClick={() => navigate(`/albums/${album._id}`)}
          >
            <img src={album.coverUrl || "https://placehold.co/400x400/0f172a/94a3b8?text=Album"} alt={album.name} />
            {album.albumType === "movie" && (
              <div className="album-badge">Movie Album</div>
            )}
            <div className="album-name">{album.name}</div>
            <div className="album-meta">{album.artist}{album.year ? ` • ${album.year}` : ""}</div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default Albums;
