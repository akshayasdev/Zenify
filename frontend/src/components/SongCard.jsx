import "../styles/songCard.css";
import { Play, Pause } from "lucide-react";

const SongCard = ({
  song,
  isActive,
  isPlaying,
  onPlay,
  setPlaying
}) => {
  const handlePlayClick = (e) => {
    e.stopPropagation();

    if (isActive) {
      setPlaying(!isPlaying);
    } else {
      onPlay(song);
    }
  };

  return (
    <div className={`song-card ${isActive ? "active" : ""}`}>
      <div className="cover-wrapper">
        <img
          src={song.coverUrl}
          alt={song.title}
          className="song-cover"
        />

        <button className="card-play-btn" onClick={handlePlayClick}>
          {isActive && isPlaying ? <Pause /> : <Play />}
        </button>
      </div>

      <p className="song-title">{song.title}</p>
      <p className="song-artist">{song.artist}</p>
    </div>
  );
};

export default SongCard;
