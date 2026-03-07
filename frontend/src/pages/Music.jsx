import Home from "./Home";

const Music = ({
  songs,
  currentSong,
  isPlaying,
  onSongSelect,
  setPlaying,
  showNotification,
  onLoadMoreSongs,
  canLoadMoreSongs,
  isLoadingMoreSongs
}) => {
  return (
    <Home
      songs={songs}
      currentSong={currentSong}
      isPlaying={isPlaying}
      onSongSelect={onSongSelect}
      setPlaying={setPlaying}
      showNotification={showNotification}
      onLoadMoreSongs={onLoadMoreSongs}
      canLoadMoreSongs={canLoadMoreSongs}
      isLoadingMoreSongs={isLoadingMoreSongs}
    />
  );
};

export default Music;

