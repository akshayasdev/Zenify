import { useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import socket from "../socket";
import { pushNotification } from "../utils/notifications";
import "../styles/room.css";

const ROOM_PLAYBACK_KEY = "roomPlaybackActive";
const RESUME_HOME_PLAYBACK_KEY = "resumeHomePlayback";
const ROOM_SESSION_EVENT = "room-session-updated";
const ROOM_PLAYBACK_EVENT = "room-playback-updated";
const API_BASE = String(import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");

const RoomView = ({ showNotification }) => {
  const { roomName, roomId } = useParams();
  const navigate = useNavigate();

  const normalizedRoomName = useMemo(
    () => roomName?.trim().toLowerCase(),
    [roomName]
  );
  const normalizedParamRoomId = useMemo(
    () => String(roomId || "").trim(),
    [roomId]
  );
  const hostStorageKey = useMemo(
    () => `roomHost:${normalizedRoomName || ""}`,
    [normalizedRoomName]
  );

  const user = JSON.parse(localStorage.getItem("user"));
  const name = String(user?.name || "Guest").trim();
  const leavingRef = useRef(false);
  const joinedKeyRef = useRef("");

  const [users, setUsers] = useState([]);
  const [host, setHost] = useState("");
  const [coHosts, setCoHosts] = useState([]);
  const [queue, setQueue] = useState([]);
  const [reactions, setReactions] = useState({ like: 0, dislike: 0 });
  const [currentSong, setCurrentSong] = useState(null);
  const [messages, setMessages] = useState([]);
  const [message, setMessage] = useState("");
  const [isExiting, setIsExiting] = useState(false);
  const [shareRoomId, setShareRoomId] = useState(normalizedParamRoomId);
  const quickEmojis = ["😀", "😂", "❤️", "🔥", "🎶", "🙌", "👏", "😍"];
  const isHost = name.toLowerCase() === String(host || "").trim().toLowerCase();
  const isCoHost = coHosts.some(
    (c) => c.toLowerCase() === name.toLowerCase()
  );
  const canControl = isHost || isCoHost;

  useEffect(() => {
    if (!user) navigate("/login");
  }, [user, navigate]);

  useEffect(() => {
    if (!normalizedRoomName) return;
    if (localStorage.getItem("roomExitRequested") === "1") {
      localStorage.removeItem("roomExitRequested");
      window.dispatchEvent(new Event(ROOM_SESSION_EVENT));
    }
  }, [normalizedRoomName]);

  useEffect(() => {
    setShareRoomId(normalizedParamRoomId);
  }, [normalizedParamRoomId]);

  useEffect(() => {
    if (!normalizedRoomName || shareRoomId) return;

    let cancelled = false;
    const hydrateRoomId = async () => {
      try {
      const response = await fetch(
        `${API_BASE}/room/by-name/${encodeURIComponent(normalizedRoomName)}`
      );
        if (!response.ok) return;
        const payload = await response.json().catch(() => ({}));
        const resolvedRoomId = String(payload?.roomId || "").trim();
        const resolvedRoomName = String(payload?.roomName || normalizedRoomName)
          .trim()
          .toLowerCase();
        if (cancelled || !resolvedRoomId) return;

        setShareRoomId(resolvedRoomId);
        if (
          resolvedRoomName !== normalizedRoomName ||
          normalizedParamRoomId !== resolvedRoomId
        ) {
          navigate(`/room/${resolvedRoomName}/${resolvedRoomId}`, { replace: true });
        }
      } catch {
        // ignore room-id fetch failures
      }
    };

    hydrateRoomId();
    return () => {
      cancelled = true;
    };
  }, [navigate, normalizedParamRoomId, normalizedRoomName, shareRoomId]);

  useEffect(() => {
    if (!user || !normalizedRoomName || isExiting) return;

    const joinScope = `${normalizedRoomName}:${name}`;
    leavingRef.current = false;
    joinedKeyRef.current = "";

    const join = () => {
      if (leavingRef.current) return;
      if (!socket.connected || !socket.id) return;
      if (localStorage.getItem("roomExitRequested") === "1") return;

      const joinKey = `${joinScope}:${socket.id}`;
      if (joinedKeyRef.current === joinKey) return;
      joinedKeyRef.current = joinKey;
      localStorage.setItem("roomSession", normalizedRoomName);
      if (shareRoomId) {
        localStorage.setItem("roomSessionId", shareRoomId);
      } else {
        localStorage.removeItem("roomSessionId");
      }
      window.dispatchEvent(new Event(ROOM_SESSION_EVENT));

      socket.emit("join-room", {
        roomName: normalizedRoomName,
        userName: name
      });

      socket.emit("get-room-state", {
        roomName: normalizedRoomName
      });
    };

    if (socket.connected) {
      join();
    } else {
      socket.connect();
    }

    socket.on("connect", join);

    return () => {
      socket.off("connect", join);
      joinedKeyRef.current = "";
    };
  }, [normalizedRoomName, name, user, isExiting, shareRoomId]);

  useEffect(() => {
    const onJoinError = (joinError) => {
      alert(joinError || "Room not found");
      localStorage.removeItem("roomSession");
      localStorage.removeItem("roomSessionId");
      window.dispatchEvent(new Event(ROOM_SESSION_EVENT));
      navigate("/room");
    };

    const onSyncState = (state) => {
      setCurrentSong(state?.song || null);
    };

    const onMessage = (data) => {
      setMessages((prev) => [...prev, data]);
    };

    const onSystemMessage = (data) => {
      if (!data?.text) return;
      // Add to room chat
      setMessages((prev) => [
        ...prev,
        { system: true, text: data.text, time: new Date().toISOString() }
      ]);
      // Also push as notification for the notification center
      pushNotification(data.text);
    };

    const onDenied = (payload) => {
      const text = payload?.message || "Only host can perform this action";
      if (typeof showNotification === "function") {
        showNotification(text);
      }
    };

    socket.on("join-error", onJoinError);
    socket.on("room-users", (roomUsers) => setUsers(roomUsers || []));
    socket.on("host-info", (hostName) => {
      const nextHost = hostName || "";
      setHost(nextHost);
      if (nextHost) {
        localStorage.setItem(hostStorageKey, nextHost);
      } else {
        localStorage.removeItem(hostStorageKey);
      }
    });
    socket.on("cohosts-info", (list) => {
      setCoHosts(Array.isArray(list) ? list : []);
    });
    socket.on("queue-update", (nextQueue) =>
      setQueue(Array.isArray(nextQueue) ? nextQueue : [])
    );
    socket.on("sync-state", onSyncState);
    socket.on("song-reactions", (data) => {
      setReactions({
        like: data?.like || 0,
        dislike: data?.dislike || 0
      });
    });
    socket.on("receive-message", onMessage);
    socket.on("system-message", onSystemMessage);
    socket.on("room-action-denied", onDenied);

    return () => {
      socket.off("join-error", onJoinError);
      socket.off("room-users");
      socket.off("host-info");
      socket.off("cohosts-info");
      socket.off("queue-update");
      socket.off("sync-state", onSyncState);
      socket.off("song-reactions");
      socket.off("receive-message", onMessage);
      socket.off("system-message", onSystemMessage);
      socket.off("room-action-denied", onDenied);
    };
  }, [navigate, showNotification, hostStorageKey]);

  const sendMessage = () => {
    const trimmed = message.trim();
    if (!trimmed) return;

    const localMessage = {
      user: name,
      message: trimmed,
      time: new Date().toISOString()
    };

    setMessages((prev) => [...prev, localMessage]);

    socket.emit("send-message", {
      roomName: normalizedRoomName,
      user: name,
      message: trimmed
    });

    setMessage("");
  };

  const appendEmoji = (emoji) => {
    setMessage((prev) => `${prev}${emoji}`);
  };

  const playQueuedSong = (queuedSong) => {
    if (!normalizedRoomName || !queuedSong || !canControl) return;

    socket.emit("play-now", {
      roomName: normalizedRoomName,
      song: queuedSong,
      by: name
    });

    if (typeof showNotification === "function") {
      showNotification(`Playing "${queuedSong.title}" now`);
    }
  };

  const promoteToCoHost = (targetUser) => {
    if (!isHost || !targetUser || targetUser === host) return;
    socket.emit("set-cohost", {
      roomName: normalizedRoomName,
      targetUser,
      add: true,
      by: name
    });
  };

  const removeCoHost = (targetUser) => {
    if (!isHost || !targetUser) return;
    socket.emit("set-cohost", {
      roomName: normalizedRoomName,
      targetUser,
      add: false,
      by: name
    });
  };

  const leaveRoom = () => {
    if (isExiting) return;
    setIsExiting(true);
    leavingRef.current = true;
    localStorage.setItem("roomExitRequested", "1");

    if (canControl && normalizedRoomName) {
      socket.emit("pause-room", {
        roomName: normalizedRoomName,
        by: name
      });
    }

    socket.emit("leave-room", {
      roomName: normalizedRoomName,
      userName: name
    });

    setCurrentSong(null);
    localStorage.removeItem("roomSession");
    localStorage.removeItem("roomSessionId");
    localStorage.removeItem(hostStorageKey);
    localStorage.setItem(RESUME_HOME_PLAYBACK_KEY, "1");
    window.dispatchEvent(new Event(ROOM_SESSION_EVENT));
    localStorage.setItem(
      ROOM_PLAYBACK_KEY,
      JSON.stringify({ playing: false, roomName: "", updatedAt: Date.now() })
    );
    window.dispatchEvent(new Event(ROOM_PLAYBACK_EVENT));

    if (typeof showNotification === "function") {
      showNotification("Left room session");
    }
    navigate("/", { replace: true });
  };

  const inviteToRoom = async () => {
    if (!normalizedRoomName) return;
    const invitePath = shareRoomId
      ? `/room/${normalizedRoomName}/${shareRoomId}`
      : `/room/${normalizedRoomName}`;
    const inviteLink = `${window.location.origin}${invitePath}`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: `Join room ${normalizedRoomName}`,
          text: `Join my Zenify room: ${normalizedRoomName}`,
          url: inviteLink
        });
        if (typeof showNotification === "function") {
          showNotification("Invite link shared");
        }
        return;
      } catch {
        // fallback to copy below
      }
    }

    try {
      await navigator.clipboard.writeText(inviteLink);
      if (typeof showNotification === "function") {
        showNotification("Invite link copied");
      }
    } catch {
      if (typeof showNotification === "function") {
        showNotification(`Share this link: ${inviteLink}`);
      }
    }
  };

  if (isExiting) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="room-page">
      <div className="room-box">
        <div className="room-header">
          <h2>Room {normalizedRoomName}</h2>
          <div className="room-header-actions">
            <button className="room-invite" onClick={inviteToRoom}>
              Invite
            </button>
            <button className="room-exit" onClick={leaveRoom} disabled={isExiting}>
              Exit
            </button>
          </div>
        </div>

        <p className="room-me">
          You are: <strong>{name}</strong>{" "}
          {isHost ? "(Host)" : isCoHost ? "(Co-host)" : ""}
        </p>

        <div className="room-section now-playing-card">
          <div className="section-title">Now Playing</div>

          {currentSong ? (
            <div className="now-playing">
              <img src={currentSong.coverUrl} alt={currentSong.title} />
              <div className="np-meta">
                <div className="np-title">{currentSong.title}</div>
                <div className="np-artist">{currentSong.artist}</div>
              </div>
              <div className="reaction-bar">
                <button
                  className="react-btn like"
                  onClick={() =>
                    socket.emit("react-song", {
                      roomName: normalizedRoomName,
                      user: name,
                      by: name,
                      type: "like"
                    })
                  }
                >
                  Like {reactions.like}
                </button>

                <button
                  className="react-btn dislike"
                  onClick={() =>
                    socket.emit("react-song", {
                      roomName: normalizedRoomName,
                      user: name,
                      by: name,
                      type: "dislike"
                    })
                  }
                >
                  Dislike {reactions.dislike}
                </button>
              </div>
            </div>
          ) : (
            <p>No song playing</p>
          )}
        </div>

        <div className="room-grid">
          <div className="room-section">
            <div className="section-title">Up Next</div>
            <p className="queue-help">
              Only host or co-hosts can add songs to this room. Ask them to queue tracks from Home or Music.
            </p>

            {queue.length === 0 && <p>Queue empty</p>}

            {queue.map((queuedSong, index) => {
              const isCurrentSong =
                !!currentSong &&
                ((queuedSong._id && currentSong._id && queuedSong._id === currentSong._id) ||
                  (queuedSong.title === currentSong.title &&
                    queuedSong.artist === currentSong.artist));

              return (
                <div
                  key={`${queuedSong._id || queuedSong.title}-${index}`}
                  className={`queue-item ${isCurrentSong ? "playing" : ""}`}
                  onClick={() => playQueuedSong(queuedSong)}
                  title={isHost ? `Play ${queuedSong.title}` : "Only host can play"}
                >
                  {queuedSong.title} - {queuedSong.artist}
                  <div className="queue-by">added by {queuedSong.addedBy || "unknown"}</div>
                  {isCurrentSong && <div className="queue-status">Now Playing</div>}
                </div>
              );
            })}
          </div>

          <div className="room-section">
            <div className="section-title">People</div>

            {users.map((roomUser) => {
              const isRoomUserHost =
                String(roomUser || "").trim().toLowerCase() ===
                String(host || "").trim().toLowerCase();
              const isRoomUserCoHost = coHosts.some(
                (c) => c.toLowerCase() === String(roomUser || "").trim().toLowerCase()
              );

              return (
                <div
                  key={roomUser}
                  className={`room-user ${isRoomUserHost ? "host-user" : isRoomUserCoHost ? "cohost-user" : ""}`}
                >
                  <span className="user-info">
                    {isRoomUserHost ? "👑" : isRoomUserCoHost ? "⭐" : "🎧"} {roomUser}
                  </span>
                  {isHost && !isRoomUserHost && (
                    <div className="room-user-actions">
                      {!isRoomUserCoHost ? (
                        <button
                          type="button"
                          className="room-cohost-btn"
                          onClick={() => promoteToCoHost(roomUser)}
                          title="Promote to Co-host"
                        >
                          Make Co-host
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="room-cohost-btn remove"
                          onClick={() => removeCoHost(roomUser)}
                          title="Remove Co-host"
                        >
                          Remove Co-host
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="room-section chat-section">
          <div className="section-title">Chat</div>

          <div className="chat-box">
            {messages.map((chatMessage, index) =>
              chatMessage.system ? (
                <div key={index} className="system-msg">
                  {chatMessage.text}
                </div>
              ) : (
                <div key={index} className="chat-msg">
                  <strong>{chatMessage.user}</strong>: {chatMessage.message}
                </div>
              )
            )}
          </div>

          <div className="emoji-bar">
            {quickEmojis.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="emoji-chip"
                onClick={() => appendEmoji(emoji)}
                title={`Add ${emoji}`}
              >
                {emoji}
              </button>
            ))}
          </div>

          <div className="chat-input">
            <input
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Type message..."
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  sendMessage();
                }
              }}
            />
            <button onClick={sendMessage}>Send</button>
          </div>
        </div>
      </div>

    </div>
  );
};

export default RoomView;
