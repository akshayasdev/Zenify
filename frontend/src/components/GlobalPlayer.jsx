import { useEffect, useRef } from "react";
import socket from "../socket";

let audioInstance = null;

export const getAudio = () => audioInstance;

const GlobalPlayer = () => {
  const audioRef = useRef(null);

  useEffect(() => {
    audioInstance = audioRef.current;

    const onPlaySong = (song) => {
      if (!song || !audioRef.current) return;

      if (audioRef.current.src !== song.audioUrl) {
        audioRef.current.src = song.audioUrl;
      }

      audioRef.current.volume = 0.8;
      audioRef.current.play().catch(console.error);
    };

    const onPause = () => {
      audioRef.current?.pause();
    };

    const onSync = (state) => {
      if (!state?.song || !audioRef.current) return;

      audioRef.current.src = state.song.audioUrl;

      if (state.isPlaying) {
        audioRef.current.play().catch(console.error);
      } else {
        audioRef.current.pause();
      }
    };

    socket.on("play-song", onPlaySong);
    socket.on("pause-song", onPause);
    socket.on("sync-state", onSync);

    return () => {
      socket.off("play-song", onPlaySong);
      socket.off("pause-song", onPause);
      socket.off("sync-state", onSync);
    };
  }, []);

  return <audio ref={audioRef} />;
};

export default GlobalPlayer;
