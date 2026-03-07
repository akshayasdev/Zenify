import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "../styles/player.css";

const YT_API_SCRIPT_ID = "yt-iframe-api-script";

const getYouTubeVideoId = (song) => {
  if (song?.youtubeVideoId) return song.youtubeVideoId;
  const link = String(song?.youtubeUrl || "").trim();
  if (!link) return "";

  try {
    const url = new URL(link);
    const host = url.hostname.toLowerCase();

    if (host.includes("youtube.com")) {
      if (url.pathname === "/watch") {
        return String(url.searchParams.get("v") || "").trim();
      }

      if (url.pathname.startsWith("/shorts/")) {
        return String(url.pathname.split("/")[2] || "").trim();
      }
    }

    if (host.includes("youtu.be")) {
      return String(url.pathname.replace("/", "") || "").trim();
    }
  } catch {
    return "";
  }

  return "";
};

const ensureYouTubeApi = () =>
  new Promise((resolve, reject) => {
    if (window.YT?.Player) {
      resolve(window.YT);
      return;
    }

    const existing = document.getElementById(YT_API_SCRIPT_ID);
    if (!existing) {
      const script = document.createElement("script");
      script.id = YT_API_SCRIPT_ID;
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onload = () => console.log("[Player] YT iframe_api script loaded");
      script.onerror = (err) => {
        console.warn("[Player] YT iframe_api failed to load", err);
        reject(new Error("YT iframe_api failed to load"));
      };
      document.body.appendChild(script);
    }

    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previous === "function") previous();
      console.log("[Player] onYouTubeIframeAPIReady fired");
      resolve(window.YT);
    };

    // Fallback: poll for YT in case onYouTubeIframeAPIReady is swallowed.
    const start = Date.now();
    const poll = setInterval(() => {
      if (window.YT?.Player) {
        clearInterval(poll);
        resolve(window.YT);
      } else if (Date.now() - start > 6000) {
        clearInterval(poll);
        reject(new Error("YT iframe_api not available after 6s"));
      }
    }, 250);
  });

const Player = ({ song, isPlaying, onToggle, onNext, onPrev }) => {
  const audioRef = useRef(null);
  const ytHostRef = useRef(null);
  const ytPlayerRef = useRef(null);
  const ytPollRef = useRef(null);
  const loadTokenRef = useRef(0);
  const onNextRef = useRef(onNext);
  const isPlayingRef = useRef(isPlaying);
  const volumeRef = useRef(0.8);

  const [progress, setProgress] = useState(0);
  const [volume, setVolume] = useState(0.8);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [interactionReady, setInteractionReady] = useState(false);

  // Prefer direct audio when available; fall back to YouTube only if no audioUrl.
  const isYouTubeSong = useMemo(
    () => !!song && !song.audioUrl && !!getYouTubeVideoId(song),
    [song]
  );

  const cleanupYouTube = useCallback(() => {
    if (ytPollRef.current) {
      clearInterval(ytPollRef.current);
      ytPollRef.current = null;
    }
    if (ytPlayerRef.current?.destroy) {
      ytPlayerRef.current.destroy();
    }
    ytPlayerRef.current = null;
  }, []);

  const logYTStatus = useCallback((label) => {
    const yt = ytPlayerRef.current;
    if (!yt) {
      console.log("[Player] YT status:", label, { player: "missing" });
      return;
    }
    const hasFns = typeof yt.getPlayerState === "function";
    const state = hasFns ? yt.getPlayerState() : undefined;
    const vol = yt.getVolume?.();
    const muted = yt.isMuted?.();
    const time = yt.getCurrentTime?.();
    const dur = yt.getDuration?.();
    console.log("[Player] YT status:", label, {
      player: "present",
      hasFns,
      state,
      vol,
      muted,
      time,
      dur
    });
  }, []);

  useEffect(() => {
    onNextRef.current = onNext;
  }, [onNext]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);

  useEffect(() => {
    const audio = audioRef.current;

    return () => {
      cleanupYouTube();
      if (!audio) return;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    };
  }, [cleanupYouTube]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
  }, [volume]);

  useEffect(() => {
    const audio = audioRef.current;
    const nextToken = loadTokenRef.current + 1;
    loadTokenRef.current = nextToken;

    console.log(
      "[Player] load song",
      song?.title || "(none)",
      "| source:",
      isYouTubeSong ? "YouTube" : song?.audioUrl ? "audio" : "none",
      "| isPlaying:",
      isPlayingRef.current
    );

    if (!song) {
      cleanupYouTube();
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
      return;
    }

    if (isYouTubeSong) {
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }

      const videoId = getYouTubeVideoId(song);
      if (!videoId) {
        console.warn("[Player] No YouTube videoId for song, skipping YT player");
        cleanupYouTube();
        return;
      }

      cleanupYouTube();
      let disposed = false;
      console.log("[Player] Creating YT player for", videoId);
      ensureYouTubeApi()
        .then((YT) => {
          if (disposed || nextToken !== loadTokenRef.current) return;
          if (!ytHostRef.current) return;

          try {
            ytPlayerRef.current = new YT.Player(ytHostRef.current, {
              videoId,
              height: "0",
              width: "0",
              playerVars: {
                autoplay: 1,
                controls: 0,
                rel: 0,
                playsinline: 1,
                enablejsapi: 1,
                modestbranding: 1
              },
              events: {
                onReady: (event) => {
                  console.log("[Player] YT ready", videoId);
                  if (disposed || nextToken !== loadTokenRef.current) return;
                  event.target.mute?.(); // start muted to satisfy autoplay
                  event.target.setVolume(Math.max(5, Math.round(volumeRef.current * 100)));
                  if (isPlayingRef.current) {
                    event.target.playVideo?.();
                  } else {
                    event.target.pauseVideo?.();
                  }
                  setInteractionReady(true);
                  setAutoplayBlocked(false);
                  setTimeout(() => {
                    if (disposed || nextToken !== loadTokenRef.current) return;
                    event.target.unMute?.();
                    event.target.setVolume(Math.max(5, Math.round(volumeRef.current * 100)));
                    logYTStatus("onReady+150ms");
                  }, 150);
                  setTimeout(() => logYTStatus("onReady+400ms"), 400);

                  ytPollRef.current = setInterval(() => {
                    if (disposed || nextToken !== loadTokenRef.current) return;
                    const duration = event.target.getDuration?.() || 0;
                    const current = event.target.getCurrentTime?.() || 0;
                    if (duration > 0) {
                      setProgress((current / duration) * 100);
                    }
                  }, 700);
                },
                onStateChange: (event) => {
                  console.log("[Player] YT state", event.data);
                  if (event.data === YT.PlayerState.ENDED) {
                    onNextRef.current?.();
                  }
                  if (event.data === YT.PlayerState.PLAYING) {
                    setAutoplayBlocked(false);
                    setInteractionReady(true);
                    logYTStatus("state->PLAYING");
                  }
                },
                onError: (event) => {
                  console.warn("[Player] YT error", event?.data, videoId);
                }
              }
            });

            console.log(
              "[Player] YT player instance",
              ytPlayerRef.current && typeof ytPlayerRef.current.playVideo === "function" ? "ok" : "missing methods"
            );

            // Snapshot shortly after construction in case onReady doesn't fire.
            setTimeout(() => {
              if (disposed || nextToken !== loadTokenRef.current) return;
              logYTStatus("post-construct-50ms");
            }, 50);

            // Fallback: if onReady hasn't fired in 3s, log status.
            setTimeout(() => {
              if (disposed || nextToken !== loadTokenRef.current) return;
              logYTStatus("fallback-3s");
            }, 3000);
          } catch (err) {
            console.warn("[Player] YT Player constructor failed", err?.message || err);
            setAutoplayBlocked(true);
          }
        })
        .catch((err) => {
          console.warn("[Player] YT setup failed", err?.message || err);
          setAutoplayBlocked(true);
        });

      return () => {
        disposed = true;
        cleanupYouTube();
      };
    }

    cleanupYouTube();

    if (!audio) return;
    if (!song.audioUrl) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      return;
    }
    audio.src = song.audioUrl;
    audio.volume = volumeRef.current;
    audio.currentTime = 0;
    audio.load();
    if (isPlayingRef.current) {
      audio
        .play()
        .then(() => {
          setAutoplayBlocked(false);
          console.log("[Player] audio play resolved", song?.title || "(no title)");
        })
        .catch((err) => {
          setAutoplayBlocked(true);
          console.warn("[Player] audio play blocked", err?.message);
        });
    }
    else audio.pause();
  }, [song, isYouTubeSong, cleanupYouTube]);

  useEffect(() => {
    if (!song) return;

    if (isYouTubeSong) {
      // If the YT iframe is not ready yet, wait until the load effect creates it.
      if (!ytPlayerRef.current) return;

      console.log("[Player] YT toggle effect isPlaying:", isPlaying);
      setAutoplayBlocked(true);
      if (isPlaying) {
        ytPlayerRef.current.mute?.();
        ytPlayerRef.current.playVideo?.();
        setTimeout(() => {
          if (!isPlayingRef.current) return;
          ytPlayerRef.current?.unMute?.();
          ytPlayerRef.current?.setVolume?.(Math.max(5, Math.round(volumeRef.current * 100)));
          logYTStatus("toggle effect after unmute");
        }, 200);
      } else {
        ytPlayerRef.current.pauseVideo?.();
        logYTStatus("toggle effect paused");
      }
      return;
    }

    const audio = audioRef.current;
    if (!audio) return;
    if (!song.audioUrl) return; // no file to play
    if (!audio.src) return; // nothing loaded yet
    if (isPlaying) {
      console.log("[Player] audio toggle effect isPlaying:", isPlaying);
      audio
        .play()
        .then(() => {
          setAutoplayBlocked(false);
          console.log("[Player] play() on toggle resolved", song?.title || "(no title)");
        })
        .catch((err) => {
          setAutoplayBlocked(true);
          console.warn("[Player] play() on toggle blocked", err?.message);
        });
    }
    else audio.pause();
  }, [isPlaying, song, isYouTubeSong]);

  useEffect(() => {
    if (!isYouTubeSong || !ytPlayerRef.current) return;
    ytPlayerRef.current.unMute?.();
    ytPlayerRef.current.setVolume?.(Math.max(5, Math.round(volume * 100)));
  }, [volume, isYouTubeSong]);

  const onTimeUpdate = () => {
    const audio = audioRef.current;
    if (!audio || !audio.duration || isYouTubeSong) return;
    setProgress((audio.currentTime / audio.duration) * 100 || 0);
  };

  const seek = (event) => {
    if (!song) return;
    const nextProgress = Number(event.target.value);
    setProgress(nextProgress);

    if (isYouTubeSong && ytPlayerRef.current) {
      const duration = ytPlayerRef.current.getDuration?.() || 0;
      if (duration > 0) ytPlayerRef.current.seekTo((nextProgress / 100) * duration, true);
      return;
    }

    const audio = audioRef.current;
    if (!audio || !audio.duration) return;
    audio.currentTime = (nextProgress / 100) * audio.duration;
  };

  const changeVolume = (event) => {
    const nextVolume = Number(event.target.value);
    setVolume(nextVolume);
    if (audioRef.current) {
      audioRef.current.volume = nextVolume;
    }
  };

  const onEnded = () => {
    if (song && !isYouTubeSong) onNextRef.current?.();
  };

  const resumePlayback = useCallback((shouldToggleIfPaused = true) => {
    setAutoplayBlocked(false);

    if (isYouTubeSong && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.playVideo?.();
        setTimeout(() => {
          ytPlayerRef.current?.unMute?.();
          ytPlayerRef.current?.setVolume?.(Math.max(5, Math.round(volumeRef.current * 100)));
          setInteractionReady(true);
          setAutoplayBlocked(false);
          logYTStatus("resumePlayback YT");
        }, 200);
      } catch {
        setAutoplayBlocked(true);
      }
      if (
        shouldToggleIfPaused &&
        !isPlayingRef.current &&
        typeof onToggle === "function"
      ) {
        onToggle();
      }
      return;
    }

    const audio = audioRef.current;
    if (audio) {
      audio.muted = false;
      audio.volume = Math.max(0.05, volumeRef.current);
      audio
        .play()
        .then(() => {
          setInteractionReady(true);
          setAutoplayBlocked(false);
        })
        .catch(() => setAutoplayBlocked(true));
      if (
        shouldToggleIfPaused &&
        !isPlayingRef.current &&
        typeof onToggle === "function"
      ) {
        onToggle();
      }
      return;
    }

    if (
      shouldToggleIfPaused &&
      !isPlayingRef.current &&
      typeof onToggle === "function"
    ) {
      onToggle();
    }
  }, [isYouTubeSong, onToggle]);

  const handlePlayClick = () => {
    resumePlayback(false);
    if (typeof onToggle === "function") {
      onToggle();
    }
  };

  useEffect(() => {
    const onInteract = () => resumePlayback();
    const onPointer = () => resumePlayback(false);
    if (interactionReady && !autoplayBlocked) return undefined;

    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onInteract);

    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onInteract);
    };
  }, [interactionReady, autoplayBlocked, resumePlayback]);

  return (
    <div className="player">
      <audio ref={audioRef} onTimeUpdate={onTimeUpdate} onEnded={onEnded} />
      <div
        ref={ytHostRef}
        style={{
          position: "absolute",
          width: "1px",
          height: "1px",
          opacity: 0.0001,
          pointerEvents: "none",
          overflow: "hidden"
        }}
      />

      <div className="player-info">
        <img
          src={song?.coverUrl || "https://placehold.co/120x120/00103a/9ec2e5?text=Music"}
          alt={song?.title || "No song selected"}
        />
      </div>

      <div className="player-center">
        <div className="player-now">
          <div className="title">{song?.title || "No song selected"}</div>
          <div className="artist">{song?.artist || "Pick a track from Home"}</div>
        </div>

        <div className="player-controls">
          <button onClick={onPrev} disabled={!song} aria-label="Previous">
            {"<<"}
          </button>
          <button className="play-btn" onClick={handlePlayClick} disabled={!song} aria-label="Play">
            {isPlaying ? "||" : ">"}
          </button>
          <button onClick={onNext} disabled={!song} aria-label="Next">
            {">>"}
          </button>
        </div>

        <div className="player-progress">
          <input
            type="range"
            min="0"
            max="100"
            step="0.1"
            value={song ? progress : 0}
            onChange={seek}
            disabled={!song}
          />
        </div>
      </div>

      <div className="player-volume">
        Vol
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={volume}
          onChange={changeVolume}
        />
      </div>
      {(!interactionReady || autoplayBlocked) && (
        <div className="player-audio-cta">
          <span>Click to allow audio playback</span>
          <button type="button" onClick={resumePlayback}>
            Start audio
          </button>
        </div>
      )}
    </div>
  );
};

export default Player;
