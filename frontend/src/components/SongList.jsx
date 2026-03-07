const SongList = ({ songs }) => {
  if (!songs.length) {
    return <p>No songs found 🎵</p>;
  }

  return (
    <div className="song-list">
      {songs.map((song) => (
        <div key={song._id} className="song-card">
          <img src={song.coverUrl} alt={song.title} />
          <h3>{song.title}</h3>
          <p>{song.artist}</p>
        </div>
      ))}
    </div>
  );
};

export default SongList;
