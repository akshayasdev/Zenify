import { useCallback, useEffect, useMemo, useState } from "react";
import { Heart, Play, Pause } from "lucide-react";
import "../styles/favorites.css";

const FAVORITE_IDS_KEY = "favoriteSongIds";
const FAVORITE_SONGS_KEY = "favoriteSongsById";

const getSongKey = (song) => {
  if (!song) return "";
  const id = String(song._id || "").trim();
  if (id) return id;

  const audioUrl = String(song.audioUrl || "").trim();
  if (audioUrl) return `audio:${audioUrl}`;

  const title = String(song.title || "").trim().toLowerCase();
  const artist = String(song.artist || "").trim().toLowerCase();
  if (!title) return "";

  return `${title}-${artist}`;
};

const sanitizeFavoriteSong = (song = {}) => ({
  _id: String(song._id || "").trim(),
  title: String(song.title || "").trim(),
  artist: String(song.artist || "").trim(),
  coverUrl: String(song.coverUrl || "").trim(),
  audioUrl: String(song.audioUrl || "").trim(),
  youtubeUrl: String(song.youtubeUrl || "").trim(),
  youtubeVideoId: String(song.youtubeVideoId || "").trim()
});

const readFavoriteSongIds = () => {
  try {
    const stored = JSON.parse(localStorage.getItem(FAVORITE_IDS_KEY) || "[]");
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
};

const readFavoriteSongsById = () => {
  try {
    const stored = JSON.parse(localStorage.getItem(FAVORITE_SONGS_KEY) || "{}");
    return stored && typeof stored === "object" ? stored : {};
  } catch {
    return {};
  }
};

const Favorites = ({ songs: appSongs = [], currentSong, isPlaying, onSongSelect, setPlaying }) => {
  const [favoriteSongIds, setFavoriteSongIds] = useState(() => readFavoriteSongIds());
  const [favoriteSongsById, setFavoriteSongsById] = useState(() => readFavoriteSongsById());

  const syncFavoritesFromStorage = useCallback(() => {
    setFavoriteSongIds(readFavoriteSongIds());
    setFavoriteSongsById(readFavoriteSongsById());
  }, []);

  useEffect(() => {
    const onFavoritesUpdated = () => syncFavoritesFromStorage();
    const onStorage = (event) => {
      const key = String(event?.key || "");
      if (key && key !== FAVORITE_IDS_KEY && key !== FAVORITE_SONGS_KEY) return;
      syncFavoritesFromStorage();
    };

    window.addEventListener("favorites-updated", onFavoritesUpdated);
    window.addEventListener("storage", onStorage);

    return () => {
      window.removeEventListener("favorites-updated", onFavoritesUpdated);
      window.removeEventListener("storage", onStorage);
    };
  }, [syncFavoritesFromStorage]);

  const mergedSongs = useMemo(() => {
    const merged = [];
    const seen = new Set();

    const addSong = (song) => {
      const key = getSongKey(song);
      if (!key || seen.has(key)) return;
      seen.add(key);
      merged.push(song);
    };

    appSongs.forEach(addSong);
    Object.values(favoriteSongsById).forEach(addSong);

    return merged;
  }, [appSongs, favoriteSongsById]);

  const favoriteSongs = useMemo(() => {
    const songMap = new Map();

    mergedSongs.forEach((song) => {
      const key = getSongKey(song);
      if (key && !songMap.has(key)) {
        songMap.set(key, song);
      }

      const legacyId = String(song?._id || "").trim();
      if (legacyId && !songMap.has(legacyId)) {
        songMap.set(legacyId, song);
      }
    });

    return favoriteSongIds
      .map((id) => songMap.get(id))
      .filter((song) => !!song);
  }, [favoriteSongIds, mergedSongs]);

  const toggleFavorite = (song) => {
    const songId = getSongKey(song);
    if (!songId) return;

    const nextSongsById = { ...favoriteSongsById };
    const isRemoving = favoriteSongIds.includes(songId);
    const nextIds = isRemoving
      ? favoriteSongIds.filter((id) => id !== songId)
      : [...favoriteSongIds, songId];

    if (isRemoving) {
      delete nextSongsById[songId];
    } else {
      nextSongsById[songId] = sanitizeFavoriteSong(song);
    }

    setFavoriteSongIds(nextIds);
    setFavoriteSongsById(nextSongsById);
    localStorage.setItem(FAVORITE_IDS_KEY, JSON.stringify(nextIds));
    localStorage.setItem(FAVORITE_SONGS_KEY, JSON.stringify(nextSongsById));
    window.dispatchEvent(new Event("favorites-updated"));
  };

  const playNow = (song) => {
    const currentKey = getSongKey(currentSong);
    const clickedKey = getSongKey(song);
    if (currentKey && clickedKey && currentKey === clickedKey) {
      setPlaying((p) => !p);
      return;
    }

    onSongSelect(song);
    setPlaying(true);
  };

  const playAll = () => {
    if (!favoriteSongs.length) return;
    onSongSelect(favoriteSongs[0]);
    setPlaying(true);
  };

  const shufflePlay = () => {
    if (!favoriteSongs.length) return;
    const index = Math.floor(Math.random() * favoriteSongs.length);
    onSongSelect(favoriteSongs[index]);
    setPlaying(true);
  };

  return (
    <div className="favorites-page spotify-favorites-page">
      <div className="favorites-hero">
        <div className="favorites-cover">
          <Heart size={42} fill="currentColor" />
        </div>
        <div className="favorites-hero-meta">
          <p className="favorites-kicker">Playlist</p>
          <h2>Favourite Songs</h2>
          <p className="favorites-summary">{favoriteSongs.length} saved tracks</p>
        </div>
      </div>

      <div className="favorites-actions">
        <button className="fav-primary-btn" onClick={playAll} disabled={!favoriteSongs.length}>
          Play
        </button>
        <button className="fav-secondary-btn" onClick={shufflePlay} disabled={!favoriteSongs.length}>
          Shuffle
        </button>
      </div>

      {favoriteSongs.length === 0 && (
        <p className="favorites-empty">No favourites yet. Add hearts from Home songs.</p>
      )}

      <div className="favorites-list">
        {favoriteSongs.length > 0 && (
          <div className="favorites-head-row">
            <span>#</span>
            <span>Title</span>
            <span>Play</span>
            <span>Like</span>
          </div>
        )}

        {favoriteSongs.map((song, index) => {
          const songKey = getSongKey(song);
          const active = !!songKey && songKey === getSongKey(currentSong);
          const imageUrl =
            song.coverUrl || "https://placehold.co/96x96/0f172a/94a3b8?text=Song";

          return (
            <div key={songKey || `${song.title}-${song.artist}-${index + 1}`} className={`favorites-row ${active ? "active" : ""}`}>
              <div className="favorites-index">{index + 1}</div>
              <img src={imageUrl} alt={song.title} />
              <div className="favorites-meta" onClick={() => playNow(song)}>
                <div className="favorites-title">{song.title}</div>
                <div className="favorites-artist">{song.artist}</div>
              </div>
              <button className="favorites-play-btn" onClick={() => playNow(song)}>
                {active && isPlaying ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <button
                className="favorites-heart-btn active"
                onClick={() => toggleFavorite(song)}
                title="Remove from favourites"
              >
                <Heart size={16} fill="currentColor" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default Favorites;