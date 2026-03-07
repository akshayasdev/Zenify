import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import {
  addSongToAlbum,
  getAlbumById,
  removeSongFromAlbum
} from "../api/albumApi";
import { getAllSongs } from "../api/songApi";
import "../styles/albumDetails.css";

const AlbumDetails = ({ onSongSelect }) => {
  const { id } = useParams();
  const [album, setAlbum] = useState(null);
  const [allSongs, setAllSongs] = useState([]);
  const [error, setError] = useState("");
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    Promise.all([getAlbumById(id), getAllSongs()])
      .then(([albumData, songsData]) => {
        setAlbum(albumData);
        setAllSongs(Array.isArray(songsData) ? songsData : []);
      })
      .catch((err) => setError(err.message || "Failed to load album"));
  }, [id]);

  const songIdsInAlbum = useMemo(
    () => new Set((album?.songs || []).map((song) => song._id)),
    [album]
  );

  const availableSongs = useMemo(
    () => allSongs.filter((song) => !songIdsInAlbum.has(song._id)),
    [allSongs, songIdsInAlbum]
  );

  const onAdd = async (songId) => {
    try {
      setUpdating(true);
      const updated = await addSongToAlbum(id, songId);
      setAlbum(updated);
    } catch (err) {
      setError(err.message || "Failed to add song");
    } finally {
      setUpdating(false);
    }
  };

  const onRemove = async (songId) => {
    try {
      setUpdating(true);
      const updated = await removeSongFromAlbum(id, songId);
      setAlbum(updated);
    } catch (err) {
      setError(err.message || "Failed to remove song");
    } finally {
      setUpdating(false);
    }
  };

  if (!album) return <p className="album-loading">Loading album...</p>;

  return (
    <div className="album-details-page">
      <div className="album-details-hero">
        <img
          src={album.coverUrl || "https://placehold.co/500x500/0f172a/94a3b8?text=Album"}
          alt={album.name}
        />
        <div>
          <p className="album-kicker">
            {album.albumType === "movie" ? "Movie Album" : "Album"}
          </p>
          <h2>{album.name}</h2>
          <p className="album-sub">
            {album.artist}
            {album.year ? ` | ${album.year}` : ""}
            {` | ${album.songs?.length || 0} songs`}
          </p>
        </div>
      </div>

      {error && <p className="album-error">{error}</p>}

      <div className="album-sections">
        <section className="album-section">
          <h3>Album Songs</h3>
          {album.songs.length === 0 && <p className="album-empty">No songs in this album.</p>}
          {album.songs.map((song) => (
            <div key={song._id} className="album-song-row">
              <div className="album-song-meta" onClick={() => onSongSelect?.(song)}>
                <div className="album-song-title">{song.title}</div>
                <div className="album-song-artist">{song.artist}</div>
              </div>
              <button
                disabled={updating}
                className="album-remove-btn"
                onClick={() => onRemove(song._id)}
              >
                Remove
              </button>
            </div>
          ))}
        </section>

        <section className="album-section">
          <h3>Add Songs</h3>
          {availableSongs.length === 0 && (
            <p className="album-empty">All songs are already in this album.</p>
          )}
          {availableSongs.map((song) => (
            <div key={song._id} className="album-song-row">
              <div className="album-song-meta">
                <div className="album-song-title">{song.title}</div>
                <div className="album-song-artist">{song.artist}</div>
              </div>
              <button
                disabled={updating}
                className="album-add-btn"
                onClick={() => onAdd(song._id)}
              >
                Add
              </button>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
};

export default AlbumDetails;
