import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import socket from "../socket";
import "../styles/roomPlayer.css";

const ROOM_PLAYBACK_KEY = "roomPlaybackActive";
const YT_API_SCRIPT_ID = "yt-iframe-api-script";
const ROOM_SESSION_EVENT = "room-session-updated";
const ROOM_PLAYBACK_EVENT = "room-playback-updated";
const PLAYING_DRIFT_THRESHOLD_SECONDS = 0.025;
const YT_PLAYING_DRIFT_THRESHOLD_SECONDS = 0.14;
const PAUSED_DRIFT_THRESHOLD_SECONDS = 0.03;
const HARD_RESYNC_SECONDS = 0.16;
const CLIENT_RESYNC_INTERVAL_MS = 100;
const MIN_SEEK_GAP_MS = 200;
const MAX_AUDIO_PLAYBACK_RATE = 1.05;
const MIN_AUDIO_PLAYBACK_RATE = 0.95;
const DRIFT_NEAR_ZERO_SECONDS = 0.012;
// Reduce startup latency: allow only small scheduled delays.
const SCHEDULED_PLAY_MIN_DELAY_MS = 15;
const MAX_SCHEDULED_PLAY_DELAY_MS = 1200;
const STRICT_SYNC_WINDOW_MS = 4000;
const STRICT_PLAYING_DRIFT_THRESHOLD_SECONDS = 0.012;
const STRICT_YT_PLAYING_DRIFT_THRESHOLD_SECONDS = 0.08;
const STRICT_HARD_RESYNC_SECONDS = 0.1;
const STRICT_MIN_SEEK_GAP_MS = 120;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const getYouTubeVideoId = (song) => {
  if (song?.youtubeVideoId) return song.youtubeVideoId;
  const raw = String(song?.youtubeUrl || "").trim();
  if (!raw) return "";

  try {
    const url = new URL(raw);
    const host = String(url.hostname || "").toLowerCase();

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
  new Promise((resolve) => {
    if (window.YT?.Player) {
      resolve(window.YT);
      return;
    }

    const existing = document.getElementById(YT_API_SCRIPT_ID);
    if (!existing) {
      const script = document.createElement("script");
      script.id = YT_API_SCRIPT_ID;
      script.src = "https://www.youtube.com/iframe_api";
      document.body.appendChild(script);
    }

    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previous === "function") previous();
      resolve(window.YT);
    };
  });

const logRoomYTStatus = (ytPlayerRef, label) => {
  const yt = ytPlayerRef.current;
  if (!yt) {
    console.log("[RoomPlayer] YT status:", label, { player: "missing" });
    return;
  }
  const hasFns = typeof yt.getPlayerState === "function";
  const state = hasFns ? yt.getPlayerState() : undefined;
  const vol = yt.getVolume?.();
  const muted = yt.isMuted?.();
  const time = yt.getCurrentTime?.();
  const dur = yt.getDuration?.();
  console.log("[RoomPlayer] YT status:", label, {
    player: "present",
    hasFns,
    state,
    vol,
    muted,
    time,
    dur
  });
};

const RoomPlayer = ({
  roomName,
  canControl = false,
  actorName = "",
  userName = "",
  autoJoin = false,
  showIdleState = true
}) => {
  const audioRef = useRef(null);
  const ytHostPlaceholderRef = useRef(null);
  const ytHostContainerRef = useRef(null);
  const ytPlayerRef = useRef(null);
  const ytPollRef = useRef(null);
  const currentSongIdRef = useRef(null);
  const clockOffsetMsRef = useRef(0);
  const latencyMsRef = useRef(120);
  const bestLatencyMsRef = useRef(Infinity);
  const lastAudioSeekAtMsRef = useRef(0);
  const lastYTSeekAtMsRef = useRef(0);
  const strictSyncUntilMsRef = useRef(0);
  const lastSyncVersionRef = useRef(0);
  const lastAcceptedSyncRef = useRef({
    syncVersion: 0,
    emittedAt: 0,
    songKey: ""
  });
  const scheduledPlayTimeoutRef = useRef(null);
  const scheduledPlayTokenRef = useRef("");
  const scheduledPlayAtMsRef = useRef(0);
  const latestSyncRef = useRef({
    songKey: "",
    isPlaying: false,
    seek: 0,
    baseSeek: 0,
    emittedAt: 0,
    playAt: 0,
    syncVersion: 0
  });

  const [song, setSong] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [interactionReady, setInteractionReady] = useState(true);
  const [volume, setVolume] = useState(0.8);
  const isYouTubeSong = useMemo(
    () => !!song && !song.audioUrl && !!getYouTubeVideoId(song),
    [song]
  );
  const isAudioSong = useMemo(() => !!song && !!song.audioUrl, [song]);

  const getEstimatedServerNowMs = useCallback(
    (nowMs = Date.now()) => nowMs + clockOffsetMsRef.current,
    []
  );

  const clearScheduledPlay = useCallback(() => {
    if (scheduledPlayTimeoutRef.current) {
      clearTimeout(scheduledPlayTimeoutRef.current);
      scheduledPlayTimeoutRef.current = null;
    }
    scheduledPlayTokenRef.current = "";
    scheduledPlayAtMsRef.current = 0;
  }, []);

  const ensureAudioOutput = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = false;
    const nextVolume = Number.isFinite(volume) ? volume : 0.8;
    audio.volume = clamp(nextVolume, 0.05, 1);
  }, [volume]);

  const ensureYouTubeOutput = useCallback(() => {
    const yt = ytPlayerRef.current;
    if (!yt) return;
    const nextVolume = Math.max(5, Math.round(clamp(volume, 0, 1) * 100));
    yt.unMute?.();
    yt.setVolume?.(nextVolume);
  }, [volume]);

  // Watchdog: if YouTube playback is marked playing but time isn't advancing, kick it.
  useEffect(() => {
    if (!isYouTubeSong || !isPlaying) return undefined;
    const yt = ytPlayerRef.current;
    if (!yt?.getCurrentTime) return undefined;
    let last = yt.getCurrentTime() || 0;
    let kicks = 0;
    const interval = setInterval(() => {
      const now = yt.getCurrentTime?.() || 0;
      const advanced = now - last;
      last = now;
      if (advanced < 0.3) {
        yt.playVideo?.();
        yt.unMute?.();
        yt.setVolume?.(Math.max(5, Math.round(clamp(volume, 0, 1) * 100)));
        kicks += 1;
        logRoomYTStatus(`watchdog-kick-${kicks}`);
        if (kicks >= 5) {
          // If still stuck after several kicks, force a reload of the same video.
          const vid = getYouTubeVideoId(song);
          if (vid && yt.loadVideoById) {
            yt.loadVideoById(vid, latestSyncRef.current?.seek || 0);
            kicks = 0;
            logRoomYTStatus("watchdog-reload");
          }
        }
      }
    }, 1200);
    return () => clearInterval(interval);
  }, [isYouTubeSong, isPlaying, volume, logRoomYTStatus, song]);

  const schedulePlayIfNeeded = useCallback(
    ({ songKey, playAt, playNow }) => {
      const playAtMs = Number(playAt || 0);
      if (!Number.isFinite(playAtMs) || playAtMs <= 0) {
        clearScheduledPlay();
        playNow();
        return false;
      }

      const delayMs = playAtMs - getEstimatedServerNowMs();
      if (delayMs <= SCHEDULED_PLAY_MIN_DELAY_MS || delayMs > MAX_SCHEDULED_PLAY_DELAY_MS) {
        clearScheduledPlay();
        playNow();
        return false;
      }

      const token = `${songKey}:${Math.round(playAtMs)}`;
      if (scheduledPlayTokenRef.current === token) {
        return true;
      }

      clearScheduledPlay();
      scheduledPlayTokenRef.current = token;
      scheduledPlayAtMsRef.current = playAtMs;
      scheduledPlayTimeoutRef.current = setTimeout(() => {
        if (scheduledPlayTokenRef.current !== token) return;
        playNow();
        clearScheduledPlay();
      }, delayMs);

      return true;
    },
    [clearScheduledPlay, getEstimatedServerNowMs]
  );

  const getTargetSeek = useCallback((syncSnapshot, nowMs = Date.now()) => {
    if (!syncSnapshot) return null;

    const baseSeek = Number(syncSnapshot.baseSeek);
    const legacySeek = Number(syncSnapshot.seek);

    if (!Number.isFinite(baseSeek) && !Number.isFinite(legacySeek)) return null;

    let targetSeek = Number.isFinite(baseSeek) ? baseSeek : legacySeek;
    if (syncSnapshot.isPlaying) {
      const playAtMs = Number(syncSnapshot.playAt || 0);
      const estimatedServerNow = nowMs + clockOffsetMsRef.current;

      if (playAtMs > 0 && Number.isFinite(baseSeek)) {
        const elapsedSinceStartMs = Math.max(0, estimatedServerNow - playAtMs);
        return Math.max(0, baseSeek + elapsedSinceStartMs / 1000);
      }

      const serverSentAt = Number(syncSnapshot.emittedAt || 0);

      if (serverSentAt > 0) {
        const elapsedMs = estimatedServerNow - serverSentAt;

        if (elapsedMs > 0 && elapsedMs < 2 * 60 * 1000) {
          targetSeek += elapsedMs / 1000;
        } else {
          targetSeek += latencyMsRef.current / 1000;
        }
      } else {
        targetSeek += latencyMsRef.current / 1000;
      }
    }

    return Math.max(0, targetSeek);
  }, []);

  const syncAudioToTarget = useCallback((
    targetSeek,
    shouldPlay,
    { force = false, allowScheduledStart = false, songKey = "" } = {}
  ) => {
    const audio = audioRef.current;
    if (!audio || typeof targetSeek !== "number" || !Number.isFinite(targetSeek)) return;
    if (!audio.currentSrc && !audio.src) return;

    const nowMs = Date.now();
    const inStrictWindow = nowMs < strictSyncUntilMsRef.current;
    const minSeekGapMs = inStrictWindow ? STRICT_MIN_SEEK_GAP_MS : MIN_SEEK_GAP_MS;
    const hardResyncSeconds = inStrictWindow ? STRICT_HARD_RESYNC_SECONDS : HARD_RESYNC_SECONDS;
    const playingDriftThreshold = inStrictWindow
      ? STRICT_PLAYING_DRIFT_THRESHOLD_SECONDS
      : PLAYING_DRIFT_THRESHOLD_SECONDS;
    const drift = targetSeek - audio.currentTime;
    const absDrift = Math.abs(drift);
    const canSeekNow = force || nowMs - lastAudioSeekAtMsRef.current >= minSeekGapMs;

    if (!shouldPlay) {
      clearScheduledPlay();
      if (force || absDrift > PAUSED_DRIFT_THRESHOLD_SECONDS) {
        try {
          audio.currentTime = Math.max(0, targetSeek);
          lastAudioSeekAtMsRef.current = nowMs;
        } catch {
          // Ignore seek attempts before metadata is ready.
        }
      }
      if (!audio.paused) audio.pause();
      if (audio.playbackRate !== 1) audio.playbackRate = 1;
      return;
    }

    const shouldHardSeek = inStrictWindow
      ? absDrift > STRICT_PLAYING_DRIFT_THRESHOLD_SECONDS
      : absDrift > hardResyncSeconds;

    if ((force || shouldHardSeek) && canSeekNow) {
      try {
        audio.currentTime = Math.max(0, targetSeek);
        lastAudioSeekAtMsRef.current = nowMs;
      } catch {
        // Ignore seek attempts before metadata is ready.
      }
      if (audio.playbackRate !== 1) audio.playbackRate = 1;
    } else if (absDrift > playingDriftThreshold) {
      const nextRate = clamp(1 + drift * 0.35, MIN_AUDIO_PLAYBACK_RATE, MAX_AUDIO_PLAYBACK_RATE);
      if (Math.abs((audio.playbackRate || 1) - nextRate) > 0.003) {
        audio.playbackRate = nextRate;
      }
    } else if (absDrift > DRIFT_NEAR_ZERO_SECONDS) {
      const nextRate = clamp(1 + drift * 0.15, MIN_AUDIO_PLAYBACK_RATE, MAX_AUDIO_PLAYBACK_RATE);
      if (Math.abs((audio.playbackRate || 1) - nextRate) > 0.005) {
        audio.playbackRate = nextRate;
      }
    } else if (audio.playbackRate !== 1) {
      audio.playbackRate = 1;
    }

    if (!allowScheduledStart && scheduledPlayAtMsRef.current > 0) {
      const remainingMs = scheduledPlayAtMsRef.current - getEstimatedServerNowMs();
      if (remainingMs > SCHEDULED_PLAY_MIN_DELAY_MS) {
        return;
      }
      clearScheduledPlay();
    }

    if (allowScheduledStart) {
      const isScheduled = schedulePlayIfNeeded({
        songKey: songKey || latestSyncRef.current.songKey,
        playAt: latestSyncRef.current.playAt,
        playNow: () => {
          ensureAudioOutput();
          if (audio.paused) audio.play().catch(() => {});
        }
      });

      if (isScheduled) {
        if (!audio.paused) audio.pause();
        return;
      }
    }

    clearScheduledPlay();
    ensureAudioOutput();
    if (audio.paused) {
      const tryPlay = (unmuteAfter = false) =>
        audio
          .play()
          .then(() => {
            if (unmuteAfter) {
              setTimeout(() => {
                audio.muted = false;
              }, 120);
            }
            setAutoplayBlocked(false);
          })
          .catch(() => false);

      // First attempt normal play
      const played = tryPlay();
      if (!played) {
        // Fallback: start muted to satisfy autoplay policies, then unmute
        audio.muted = true;
        tryPlay(true);
      }
    }
  }, [clearScheduledPlay, ensureAudioOutput, getEstimatedServerNowMs, schedulePlayIfNeeded]);

  const syncYouTubeToTarget = useCallback((
    targetSeek,
    shouldPlay,
    { force = false, allowScheduledStart = false, songKey = "" } = {}
  ) => {
    const yt = ytPlayerRef.current;
    if (!yt || typeof targetSeek !== "number" || !Number.isFinite(targetSeek)) return;

    const nowMs = Date.now();
    const inStrictWindow = nowMs < strictSyncUntilMsRef.current;
    const minSeekGapMs = inStrictWindow ? STRICT_MIN_SEEK_GAP_MS : MIN_SEEK_GAP_MS;
    const hardResyncSeconds = inStrictWindow ? STRICT_HARD_RESYNC_SECONDS : HARD_RESYNC_SECONDS;
    const duration = yt.getDuration?.() || 0;
    const current = yt.getCurrentTime?.() || 0;
    const drift = targetSeek - current;
    const absDrift = Math.abs(drift);
    const threshold = shouldPlay
      ? (inStrictWindow
        ? STRICT_YT_PLAYING_DRIFT_THRESHOLD_SECONDS
        : YT_PLAYING_DRIFT_THRESHOLD_SECONDS)
      : PAUSED_DRIFT_THRESHOLD_SECONDS;
    const canSeekNow = force || nowMs - lastYTSeekAtMsRef.current >= minSeekGapMs;
    const shouldSeek =
      canSeekNow &&
      (force || (inStrictWindow ? absDrift > STRICT_YT_PLAYING_DRIFT_THRESHOLD_SECONDS : absDrift > hardResyncSeconds) || absDrift > threshold);

    if (duration > 0 && shouldSeek) {
      const maxSeek = Math.max(0, duration - 0.05);
      yt.seekTo(clamp(targetSeek, 0, maxSeek), true);
      lastYTSeekAtMsRef.current = nowMs;
    }

    if (!shouldPlay) {
      clearScheduledPlay();
      yt.pauseVideo?.();
      return;
    }

    if (!allowScheduledStart && scheduledPlayAtMsRef.current > 0) {
      const remainingMs = scheduledPlayAtMsRef.current - getEstimatedServerNowMs();
      if (remainingMs > SCHEDULED_PLAY_MIN_DELAY_MS) {
        return;
      }
      clearScheduledPlay();
    }

    if (allowScheduledStart) {
      const isScheduled = schedulePlayIfNeeded({
        songKey: songKey || latestSyncRef.current.songKey,
        playAt: latestSyncRef.current.playAt,
        playNow: () => {
          ensureYouTubeOutput();
          yt.playVideo?.();
        }
      });

      if (isScheduled) {
        yt.pauseVideo?.();
        return;
      }
    }

    clearScheduledPlay();
    ensureYouTubeOutput();
    yt.playVideo?.();
  }, [clearScheduledPlay, ensureYouTubeOutput, getEstimatedServerNowMs, schedulePlayIfNeeded]);

  const syncCurrentMedia = useCallback(
    ({ force = false, allowScheduledStart = false } = {}) => {
      const snapshot = latestSyncRef.current;
      if (!snapshot.songKey) return;

      const targetSeek = getTargetSeek(snapshot);
      if (typeof targetSeek !== "number") return;

      const shouldPlay = !!snapshot.isPlaying;

      // If we have audioUrl, prefer audio element first.
      if (snapshot.song?.audioUrl) {
        syncAudioToTarget(targetSeek, shouldPlay, {
          force,
          allowScheduledStart,
          songKey: snapshot.songKey
        });
        if (shouldPlay) return; // audio is primary; YouTube not needed
      }

      // Otherwise, fall back to YouTube if available.
      if (isYouTubeSong && ytPlayerRef.current) {
        syncYouTubeToTarget(targetSeek, shouldPlay, {
          force,
          allowScheduledStart,
          songKey: snapshot.songKey
        });
      }
    },
    [getTargetSeek, syncAudioToTarget, syncYouTubeToTarget, isYouTubeSong]
  );

  const resumePlayback = useCallback(() => {
    setInteractionReady(true);
    // Try immediate sync; audio fallback will attempt muted autoplay if needed.
    syncCurrentMedia({ force: true, allowScheduledStart: true });
  }, [syncCurrentMedia]);

  useEffect(() => {
    // Attempt immediate playback on mount
    resumePlayback();
    return undefined;
  }, [resumePlayback]);

  const cleanupAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }, []);

  const removeYouTubeContainer = useCallback(() => {
    const container = ytHostContainerRef.current;
    if (!container) return;
    if (container.parentElement) {
      container.parentElement.removeChild(container);
    }
    ytHostContainerRef.current = null;
  }, []);

  const ensureYouTubeContainer = useCallback(() => {
    removeYouTubeContainer();
    const placeholder = ytHostPlaceholderRef.current;
    if (!placeholder) return null;
    const container = document.createElement("div");
    container.style.position = "absolute";
    container.style.width = "1px";
    container.style.height = "1px";
    container.style.opacity = "0.0001";
    container.style.pointerEvents = "none";
    container.style.overflow = "hidden";
    placeholder.appendChild(container);
    ytHostContainerRef.current = container;
    return container;
  }, [removeYouTubeContainer]);

  const cleanupYouTube = useCallback(() => {
    if (ytPollRef.current) {
      clearInterval(ytPollRef.current);
      ytPollRef.current = null;
    }
    if (ytPlayerRef.current?.destroy) {
      ytPlayerRef.current.destroy();
    }
    ytPlayerRef.current = null;
    removeYouTubeContainer();
  }, [removeYouTubeContainer]);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.volume = volume;
    }
    if (ytPlayerRef.current?.setVolume) {
      ytPlayerRef.current.unMute?.();
      ytPlayerRef.current.setVolume(Math.round(volume * 100));
    }
  }, [volume]);

  useEffect(() => {
    const playing = !!(isPlaying && song);
    localStorage.setItem(
      ROOM_PLAYBACK_KEY,
      JSON.stringify({
        playing,
        roomName: roomName || "",
        updatedAt: Date.now()
      })
    );
    console.log(
      "[RoomPlayer] playback:",
      playing,
      "| song:",
      song?.title || "(none)",
      "| room:",
      roomName || "(none)"
    );
    window.dispatchEvent(new Event(ROOM_PLAYBACK_EVENT));
  }, [isPlaying, song, roomName]);

  // Diagnostic audio event logging (local only; safe to remove later)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onPlay = () => console.log("[RoomPlayer] audio play");
    const onPlaying = () => console.log("[RoomPlayer] audio playing");
    const onPause = () => console.log("[RoomPlayer] audio pause");
    const onError = () => {
      const err = audio.error;
      console.warn("[RoomPlayer] audio error", err?.code, err?.message, err);
    };

    audio.addEventListener("play", onPlay);
    audio.addEventListener("playing", onPlaying);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("error", onError);

    return () => {
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("playing", onPlaying);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("error", onError);
    };
  }, []);

  useEffect(() => {
    if (!autoJoin || !roomName) return undefined;

    const normalizedUser = String(userName || "Guest").trim();
    let joinedKey = "";

    const join = () => {
      if (!socket.connected || !socket.id) return;

      const nextKey = `${roomName}:${normalizedUser}:${socket.id}`;
      if (joinedKey === nextKey) return;
      joinedKey = nextKey;

      socket.emit("join-room", {
        roomName,
        userName: normalizedUser
      });

      socket.emit("get-room-state", { roomName });
    };

    if (socket.connected) {
      join();
    } else {
      socket.connect();
    }

    socket.on("connect", join);

    return () => {
      socket.off("connect", join);
      joinedKey = "";
    };
  }, [autoJoin, roomName, userName]);

  useEffect(() => {
    if (!roomName) return undefined;

    const normalizedRoom = String(roomName || "").trim().toLowerCase();
    const onJoinError = () => {
      const currentSessionRoom = String(localStorage.getItem("roomSession") || "")
        .trim()
        .toLowerCase();
      if (currentSessionRoom && currentSessionRoom !== normalizedRoom) return;

      localStorage.removeItem("roomSession");
      localStorage.setItem(
        ROOM_PLAYBACK_KEY,
        JSON.stringify({
          playing: false,
          roomName: "",
          updatedAt: Date.now()
        })
      );
      window.dispatchEvent(new Event(ROOM_SESSION_EVENT));
      window.dispatchEvent(new Event(ROOM_PLAYBACK_EVENT));
    };

    socket.on("join-error", onJoinError);
    return () => {
      socket.off("join-error", onJoinError);
    };
  }, [roomName]);

  useEffect(() => {
    if (!roomName) return undefined;

    let cancelled = false;
    let warmupTicks = 0;
    bestLatencyMsRef.current = Infinity;

    const syncClock = () => {
      const clientSentAt = Date.now();

      socket.emit("clock-sync", { clientSentAt }, (payload = {}) => {
        if (cancelled) return;

        const serverNow = Number(payload?.serverNow || 0);
        if (!Number.isFinite(serverNow) || serverNow <= 0) return;

        const clientReceivedAt = Date.now();
        const roundTripMs = Math.max(0, clientReceivedAt - clientSentAt);
        if (!Number.isFinite(roundTripMs) || roundTripMs > 4000) return;
        const oneWayLatencyMs = roundTripMs / 2;
        const estimatedOffsetMs = serverNow - (clientSentAt + oneWayLatencyMs);

        // Ignore obviously invalid offsets that indicate bad clock readings.
        if (Math.abs(estimatedOffsetMs) > 5 * 60 * 1000) return;

        const isBetterSample = oneWayLatencyMs < bestLatencyMsRef.current;
        if (isBetterSample) {
          bestLatencyMsRef.current = oneWayLatencyMs;
          clockOffsetMsRef.current = estimatedOffsetMs;
        } else {
          const isCloseToBest = oneWayLatencyMs <= bestLatencyMsRef.current + 8;
          if (isCloseToBest) {
            const prevOffset = clockOffsetMsRef.current;
            clockOffsetMsRef.current =
              prevOffset === 0
                ? estimatedOffsetMs
                : prevOffset * 0.8 + estimatedOffsetMs * 0.2;
          }
        }

        const clampedLatency = Math.max(25, Math.min(220, oneWayLatencyMs));
        const prevLatency = latencyMsRef.current;
        latencyMsRef.current =
          prevLatency === 0
            ? clampedLatency
            : prevLatency * 0.8 + clampedLatency * 0.2;
      });
    };

    syncClock();
    const warmupId = setInterval(() => {
      warmupTicks += 1;
      syncClock();
      if (warmupTicks >= 3) {
        clearInterval(warmupId);
      }
    }, 120);
    const intervalId = setInterval(syncClock, 1000);

    return () => {
      cancelled = true;
      clearInterval(warmupId);
      clearInterval(intervalId);
    };
  }, [roomName]);

  useEffect(() => {
    if (!roomName) return undefined;

    const intervalId = setInterval(() => {
      if (!latestSyncRef.current.songKey) return;
      if (latestSyncRef.current.songKey !== currentSongIdRef.current) return;
      syncCurrentMedia();
    }, CLIENT_RESYNC_INTERVAL_MS);

    return () => {
      clearInterval(intervalId);
    };
  }, [roomName, syncCurrentMedia]);

  useEffect(() => {
    if (!roomName) return undefined;

    const resyncVisiblePage = () => {
      if (document.visibilityState !== "visible") return;
      socket.emit("get-room-state", { roomName });
      syncCurrentMedia({ force: true, allowScheduledStart: true });
    };

    document.addEventListener("visibilitychange", resyncVisiblePage);
    window.addEventListener("focus", resyncVisiblePage);

    return () => {
      document.removeEventListener("visibilitychange", resyncVisiblePage);
      window.removeEventListener("focus", resyncVisiblePage);
    };
  }, [roomName, syncCurrentMedia]);

  useEffect(() => {
    const onSync = async ({
      song: incomingSong,
      isPlaying: incomingIsPlaying,
      seek,
      baseSeek,
      emittedAt,
      playAt,
      syncVersion
    }) => {
      const previousSnapshot = latestSyncRef.current;
      const incomingSyncVersion = Number.isFinite(Number(syncVersion)) ? Number(syncVersion) : 0;
      const incomingEmittedAt = Number.isFinite(Number(emittedAt)) ? Number(emittedAt) : 0;

      if (!incomingSong) {
        setSong(null);
        setIsPlaying(false);
        clearScheduledPlay();
        latestSyncRef.current = {
          songKey: "",
          isPlaying: false,
          seek: 0,
          baseSeek: 0,
          emittedAt: 0,
          playAt: 0,
          syncVersion: 0
        };
        lastAcceptedSyncRef.current = {
          syncVersion: 0,
          emittedAt: 0,
          songKey: ""
        };
        strictSyncUntilMsRef.current = 0;
        lastSyncVersionRef.current = 0;
        currentSongIdRef.current = null;
        cleanupAudio();
        cleanupYouTube();
        setProgress(0);
        return;
      }

      const incomingSongKey =
        incomingSong._id ||
        incomingSong.audioUrl ||
        incomingSong.youtubeVideoId ||
        `${incomingSong.title}-${incomingSong.artist}-${incomingSong.coverUrl || ""}`;

      const previouslyAccepted = lastAcceptedSyncRef.current;
      const staleByVersion = incomingSyncVersion < Number(previouslyAccepted.syncVersion || 0);
      const staleByEmission =
        incomingSyncVersion === Number(previouslyAccepted.syncVersion || 0) &&
        incomingSongKey === String(previouslyAccepted.songKey || "") &&
        incomingEmittedAt > 0 &&
        Number(previouslyAccepted.emittedAt || 0) > 0 &&
        incomingEmittedAt + 20 < Number(previouslyAccepted.emittedAt || 0);

      if (staleByVersion || staleByEmission) {
        return;
      }

      lastAcceptedSyncRef.current = {
        syncVersion: incomingSyncVersion,
        emittedAt: incomingEmittedAt,
        songKey: incomingSongKey
      };

      setSong(incomingSong);
      setIsPlaying(!!incomingIsPlaying);

      latestSyncRef.current = {
        songKey: incomingSongKey,
        isPlaying: !!incomingIsPlaying,
        seek: Number.isFinite(Number(seek)) ? Number(seek) : 0,
        baseSeek: Number.isFinite(Number(baseSeek)) ? Number(baseSeek) : 0,
        emittedAt: incomingEmittedAt,
        playAt: Number.isFinite(Number(playAt)) ? Number(playAt) : 0,
        syncVersion: incomingSyncVersion
      };

      const isNewSong = currentSongIdRef.current !== incomingSongKey;
      if (isNewSong) {
        clearScheduledPlay();
      }
      const currentSnapshot = latestSyncRef.current;
      const playAtChanged =
        Math.abs(Number(currentSnapshot.playAt || 0) - Number(previousSnapshot.playAt || 0)) > 25;
      const shouldAlignStart =
        isNewSong ||
        (!!incomingIsPlaying && !previousSnapshot.isPlaying) ||
        (!!incomingIsPlaying && playAtChanged);
      const versionChanged = incomingSyncVersion !== Number(lastSyncVersionRef.current || 0);

      if (versionChanged || shouldAlignStart) {
        strictSyncUntilMsRef.current = Date.now() + STRICT_SYNC_WINDOW_MS;
      }

      lastSyncVersionRef.current = incomingSyncVersion;

      const nextIsYouTube = !incomingSong.audioUrl && !!getYouTubeVideoId(incomingSong);
      const nextHasAudio = !!incomingSong.audioUrl;

      if (nextIsYouTube) {
        cleanupAudio();
        const videoId = getYouTubeVideoId(incomingSong);

        if (isNewSong) {
          currentSongIdRef.current = incomingSongKey;
          cleanupYouTube();
          if (!videoId) return;
          const host = ensureYouTubeContainer();
          if (!host) return;
          const YT = await ensureYouTubeApi();

        ytPlayerRef.current = new YT.Player(host, {
            height: "0",
            width: "0",
            videoId,
            playerVars: {
              autoplay: 0,
              controls: 0,
              rel: 0,
              playsinline: 1,
              enablejsapi: 1,
              modestbranding: 1
            },
            events: {
              onReady: (event) => {
                console.log("[RoomPlayer] YT ready", videoId);
                const targetVol = Math.max(5, Math.round(volume * 100));
                
                // Always mute initially, try to unmute after user interaction (browser autoplay policy)
                event.target.mute?.();
                event.target.setVolume(targetVol);
                
                if (latestSyncRef.current?.isPlaying) {
                  event.target.playVideo?.();
                }
                
                // Unmute after a short delay to satisfy browser autoplay policies
                setTimeout(() => {
                  event.target.unMute?.();
                  event.target.setVolume(targetVol);
                  logRoomYTStatus("unmute-150ms");
                }, 150);
                
                // Extra volume boost in case first unmute didn't work
                setTimeout(() => {
                  event.target.unMute?.();
                  event.target.setVolume(targetVol);
                  logRoomYTStatus("unmute-400ms");
                }, 400);
                
                // Final check - make sure playing if needed
                setTimeout(() => {
                  if (latestSyncRef.current?.isPlaying && !event.target.isPlaying?.()) {
                    event.target.playVideo?.();
                  }
                }, 600);
                
                syncCurrentMedia({ force: true, allowScheduledStart: shouldAlignStart });
                ytPollRef.current = setInterval(() => {
                  const duration = event.target.getDuration?.() || 0;
                  const current = event.target.getCurrentTime?.() || 0;
                  if (duration > 0) setProgress((current / duration) * 100);
                }, 700);
                logRoomYTStatus("onReady");
              },
              onStateChange: (event) => {
                console.log("[RoomPlayer] YT state", event.data);
                if (event.data === YT.PlayerState.ENDED && canControl) {
                  socket.emit("song-ended", { roomName, by: actorName });
                } else if (event.data === YT.PlayerState.PLAYING) {
                  ytPlayerRef.current?.unMute?.();
                  ytPlayerRef.current?.setVolume?.(Math.max(5, Math.round(volume * 100)));
                  logRoomYTStatus("state->PLAYING");
                } else if (event.data === YT.PlayerState.UNSTARTED || event.data === YT.PlayerState.PAUSED) {
                  // Aggressive nudge if unstarted/paused while we expect playing.
                  const kick = () => {
                    ytPlayerRef.current?.playVideo?.();
                    ytPlayerRef.current?.unMute?.();
                    ytPlayerRef.current?.setVolume?.(Math.max(5, Math.round(volume * 100)));
                    logRoomYTStatus("nudge-from-unstarted");
                  };
                  kick();
                  setTimeout(kick, 350);
                  setTimeout(kick, 900);
                }
              },
              onError: (event) => {
                console.warn("[RoomPlayer] YT error", event?.data, videoId);
              }
            }
          });
        } else {
          syncCurrentMedia({
            force: versionChanged || shouldAlignStart,
            allowScheduledStart: shouldAlignStart
          });
          ensureYouTubeOutput();
          if (incomingIsPlaying && ytPlayerRef.current?.playVideo) {
            ytPlayerRef.current.playVideo();
            ytPlayerRef.current.unMute?.();
            ytPlayerRef.current.setVolume?.(Math.max(5, Math.round(volume * 100)));
            logRoomYTStatus("force-play-existing");
          }
        }
      } else {
        // Prefer plain audio when audioUrl exists
        cleanupYouTube();
        const audio = audioRef.current;
        if (!audio) return;
        if (!nextHasAudio) return;

        if (isNewSong) {
          currentSongIdRef.current = incomingSongKey;
          audio.src = incomingSong.audioUrl;
          audio.addEventListener(
            "loadedmetadata",
            () => {
              syncCurrentMedia({ force: true, allowScheduledStart: shouldAlignStart });
            },
            { once: true }
          );
          audio.load();
        } else {
          syncCurrentMedia({
            force: versionChanged || shouldAlignStart,
            allowScheduledStart: shouldAlignStart
          });
        }
      }
    };

    socket.on("sync-state", onSync);
    if (roomName) socket.emit("get-room-state", { roomName });

    return () => {
      socket.off("sync-state", onSync);
      clearScheduledPlay();
      cleanupAudio();
      cleanupYouTube();
      currentSongIdRef.current = null;
      strictSyncUntilMsRef.current = 0;
      lastSyncVersionRef.current = 0;
      lastAcceptedSyncRef.current = {
        syncVersion: 0,
        emittedAt: 0,
        songKey: ""
      };
      latestSyncRef.current = {
        songKey: "",
        isPlaying: false,
        seek: 0,
        baseSeek: 0,
        emittedAt: 0,
        playAt: 0,
        syncVersion: 0
      };
      localStorage.setItem(
        ROOM_PLAYBACK_KEY,
        JSON.stringify({ playing: false, roomName: roomName || "", updatedAt: Date.now() })
      );
      window.dispatchEvent(new Event(ROOM_PLAYBACK_EVENT));
    };
  }, [roomName, canControl, actorName, volume, syncCurrentMedia, cleanupAudio, cleanupYouTube, clearScheduledPlay]);

  const onTimeUpdate = () => {
    if (isYouTubeSong && !isAudioSong) return;
    const audio = audioRef.current;
    if (!audio || !audio.duration) return;
    setProgress((audio.currentTime / audio.duration) * 100);
  };

  const togglePlay = async () => {
    if (!canControl || !song) return;
    if (isPlaying) {
      setIsPlaying(false);
      socket.emit("pause-room", { roomName, by: actorName });
      return;
    }
    setIsPlaying(true);
    socket.emit("resume-room", { roomName, by: actorName });
  };

  const next = () => {
    if (!canControl) return;
    socket.emit("song-ended", { roomName, by: actorName });
  };

  const prev = () => {
    if (!canControl) return;
    socket.emit("play-prev", { roomName, by: actorName });
  };

  const changeVolume = (event) => {
    setVolume(Number(event.target.value));
  };

  if (!song && !showIdleState) {
    return (
      <>
        <audio ref={audioRef} onTimeUpdate={onTimeUpdate} onEnded={next} />
        <div ref={ytHostPlaceholderRef} style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }} />
      </>
    );
  }

  if (!song) {
    return (
      <div className="room-player room-player-empty">
        <audio ref={audioRef} onTimeUpdate={onTimeUpdate} onEnded={next} />
        <div ref={ytHostPlaceholderRef} style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }} />
        Waiting for music
      </div>
    );
  }

  return (
    <>
      <div className="room-player">
        <audio ref={audioRef} onTimeUpdate={onTimeUpdate} onEnded={next} />
        <div
          ref={ytHostPlaceholderRef}
          style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }}
        />

        <div className="room-player-info">
          <img src={song.coverUrl} alt={song.title} />
        </div>

        <div className="room-player-center">
          <div className="room-player-now">
            <div className="title">{song.title}</div>
            <div className="artist">{song.artist}</div>
          </div>

          <div className="room-player-controls">
            <button type="button" onClick={prev} aria-label="Previous song" disabled={!canControl}>
              {"<<"}
            </button>
            <button
              type="button"
              className="play-btn"
              onClick={togglePlay}
              aria-label="Play or pause"
              disabled={!canControl}
            >
              {isPlaying ? "||" : ">"}
            </button>
            <button type="button" onClick={next} aria-label="Next song" disabled={!canControl}>
              {">>"}
            </button>
          </div>

          <div className="room-player-progress">
            <input type="range" value={progress} readOnly />
          </div>
        </div>

        <div className="room-player-volume">
          <span>Vol</span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            onChange={changeVolume}
          />
        </div>
      </div>
      {/* Autoplay CTA removed per request; playback now attempts immediately */}
    </>
  );
};

export default RoomPlayer;
