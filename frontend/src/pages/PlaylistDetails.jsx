import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import {
  addSongToPlaylist,
  getPlaylistById,
  removeSongFromPlaylist
} from "../api/playlistApi";
import { getAllSongs } from "../api/songApi";
import "../styles/playlistDetails.css";

const getSongIdentity = (song) => {
  if (!song) return "";

  const id = String(song._id || "").trim();
  if (id) return id;

  const title = String(song.title || "").trim();
  const artist = String(song.artist || "").trim();
  return `${title}-${artist}`.toLowerCase();
};

const mergeUniqueSongs = (baseList = [], incomingList = []) => {
  const seen = new Set();
  const merged = [];

  [...baseList, ...incomingList].forEach((song) => {
    const key = getSongIdentity(song);
    if (!key || seen.has(key)) return;
    seen.add(key);
    merged.push(song);
  });

  return merged;
};

const PlaylistDetails = ({ onSongSelect, songs = [] }) => {
  const { id } = useParams();
  const [playlist, setPlaylist] = useState(null);
  const [dbSongs, setDbSongs] = useState([]);
  const [error, setError] = useState("");
  const [isUpdating, setIsUpdating] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        setError("");
        const [playlistData, songsData] = await Promise.all([
          getPlaylistById(id),
          getAllSongs()
        ]);

        setPlaylist(playlistData);
        setDbSongs(Array.isArray(songsData) ? songsData : []);
      } catch (err) {
        setError(err.message || "Failed to load playlist details");
      }
    };

    load();
  }, [id]);

  const songIdsInPlaylist = useMemo(() => {
    return new Set((playlist?.songs || []).map(getSongIdentity).filter(Boolean));
  }, [playlist]);

  const mergedSongs = useMemo(() => {
    const appSongs = Array.isArray(songs) ? songs : [];
    return mergeUniqueSongs(dbSongs, appSongs);
  }, [dbSongs, songs]);

  const availableSongs = useMemo(() => {
    return mergedSongs.filter((song) => !songIdsInPlaylist.has(getSongIdentity(song)));
  }, [mergedSongs, songIdsInPlaylist]);

  const handleAddSong = async (song) => {
    try {
      setIsUpdating(true);
      setError("");
      const updated = await addSongToPlaylist(id, song?._id, song);
      setPlaylist(updated);
    } catch (err) {
      setError(err.message || "Failed to add song");
    } finally {
      setIsUpdating(false);
    }
  };

  const handleRemoveSong = async (songId) => {
    try {
      setIsUpdating(true);
      setError("");
      const updated = await removeSongFromPlaylist(id, songId);
      setPlaylist(updated);
    } catch (err) {
      setError(err.message || "Failed to remove song");
    } finally {
      setIsUpdating(false);
    }
  };



  if (!playlist) return <p className="playlist-loading">Loading playlist...</p>;

  return (
    <div className="playlist-details">
      <div className="playlist-details-header">
        <div>
          <h2>{playlist.name}</h2>
          <p>{playlist.songs?.length || 0} songs</p>
        </div>

      </div>

      {error && <p className="playlist-error">{error}</p>}

      <div className="playlist-section">
        <h3>Playlist Songs</h3>
        {playlist.songs.length === 0 && (
          <p className="playlist-empty">No songs in this playlist yet.</p>
        )}

        {playlist.songs.map((song) => (
          <div key={song._id} className="playlist-song-row">
            <div
              className="playlist-song-info"
              onClick={() => onSongSelect?.(song)}
              title="Play song"
            >
              <div className="song-title">{song.title}</div>
              <div className="song-artist">{song.artist}</div>
            </div>
            <button
              className="playlist-remove-btn"
              disabled={isUpdating}
              onClick={() => handleRemoveSong(song._id)}
            >
              Remove
            </button>
          </div>
        ))}
      </div>

      <div className="playlist-section">
        <h3>Add Songs</h3>
        {availableSongs.length === 0 && (
          <p className="playlist-empty">All songs are already in this playlist.</p>
        )}

        {availableSongs.map((song) => (
          <div key={getSongIdentity(song)} className="playlist-song-row add-row">
            <div className="playlist-song-info">
              <div className="song-title">{song.title}</div>
              <div className="song-artist">{song.artist}</div>
            </div>
            <button
              className="playlist-add-btn"
              disabled={isUpdating}
              onClick={() => handleAddSong(song)}
            >
              Add
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

export default PlaylistDetails;
