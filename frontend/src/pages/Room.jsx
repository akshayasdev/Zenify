import { useEffect, useState } from "react";
import socket from "../socket";
import "../styles/room.css";

const generateRoomId = () =>
  Math.random().toString(36).substring(2, 8).toUpperCase();

const Room = () => {
  /* USER */
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  /* ROOM */
  const [roomId, setRoomId] = useState("");
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState("");

  /* CHAT */
  const [messages, setMessages] = useState([]);
  const [message, setMessage] = useState("");
  const [typingUser, setTypingUser] = useState("");

  /* ROOM STATE */
  const [users, setUsers] = useState([]);
  const [host, setHost] = useState("");
  const [locked, setLocked] = useState(false);

  /* QUEUE + VOTE */
  const [queue, setQueue] = useState([]);
  const [skipVotes, setSkipVotes] = useState({ votes: 0, total: 0 });
  const [hasVoted, setHasVoted] = useState(false);
  const emojis = ["😀", "😂", "❤️", "🔥", "🎧"];

  /* =========================
     SOCKET LISTENERS
  ========================= */
  useEffect(() => {
    socket.on("receive-message", (data) => {
      setMessages((prev) => [...prev, data]);
    });

    socket.on("system-message", (data) => {
      setMessages((prev) => [
        ...prev,
        { system: true, text: data.text }
      ]);

      socket.on("skip-votes",(data)=>{
        setSkipVotes(data);

        if (data.votes === 0){
          setHasVoted(false)
        }
      })
    });

    socket.on("typing", (user) => {
      setTypingUser(user);
      setTimeout(() => setTypingUser(""), 1500);
    });

    socket.on("room-users", setUsers);
    socket.on("host-info", setHost);
    socket.on("room-locked", setLocked);
    socket.on("queue-update", setQueue);
    socket.on("skip-votes", setSkipVotes);


    return () => {
      socket.off("receive-message");
      socket.off("system-message");
      socket.off("typing");
      socket.off("room-users");
      socket.off("host-info");
      socket.off("room-locked");
      socket.off("queue-update");
      socket.off("skip-votes");
    };
  }, []);

  /* =========================
     CREATE ROOM
  ========================= */
  const createRoom = () => {
    if (!name || !email || !password) {
      setError("All fields are required");
      return;
    }

    const id = generateRoomId();
    setRoomId(id);

    socket.emit("join-room", {
      roomId: id,
      username: name,
      password
    });

    setJoined(true);
    localStorage.setItem("roomId", id);
  };

  /* =========================
     JOIN ROOM
  ========================= */
  const joinRoom = () => {
    if (!name || !email || !password || !roomId) {
      setError("All fields are required");
      return;
    }

    socket.emit("join-room", {
      roomId,
      username: name,
      password
    });

    setJoined(true);
    localStorage.setItem("roomId", roomId);
  };

  /* =========================
     SEND MESSAGE
  ========================= */
  const sendMessage = () => {
    if (!message.trim()) return;

    socket.emit("send-message", {
      roomId,
      user: name,
      message
    });

    setMessage("");
  };

  /* =========================
     VOTE SKIP
  ========================= */
  const voteSkip = () => {
    if (hasVoted) return;
    socket.emit("vote-skip", { roomId, user: name });
    setHasVoted(true);
  };

  const forceSkip = () => {
    socket.emit("force-skip", { roomId, user: name });
  };

  return (
    <div className="room-page">
      <div className="room-box">
        <h2 className="room-title">🎧 Listen Together</h2>

        {/* JOIN / CREATE */}
        {!joined && (
          <>
            <div className="room-fields">
              <input className="room-input" placeholder="Name" onChange={(e) => setName(e.target.value)} />
              <input className="room-input" placeholder="Email" onChange={(e) => setEmail(e.target.value)} />
              <input className="room-input" type="password" placeholder="Room Password" onChange={(e) => setPassword(e.target.value)} />
              <input className="room-input" placeholder="Room ID (Join only)" onChange={(e) => setRoomId(e.target.value)} />
            </div>

            {error && <p className="room-error">{error}</p>}

            <div className="room-actions">
              <button className="room-btn primary" onClick={createRoom}>Create</button>
              <button className="room-btn secondary" onClick={joinRoom}>Join</button>
            </div>
          </>
        )}

        {/* ROOM UI */}
        {joined && (
          <>
            <p className="room-id">Room ID: <span>{roomId}</span></p>

            {/* HOST CONTROLS */}
            {name === host && (
              <div className="room-actions">
                <button
                  className="room-btn secondary"
                  onClick={() =>
                    socket.emit("toggle-lock", { roomId, user: name })
                  }
                >
                  {locked ? "Unlock 🔓" : "Lock 🔒"}
                </button>

                <button className="room-btn secondary" onClick={forceSkip}>
                  ⏭ Force Skip
                </button>
              </div>
            )}

            {/* VOTE SKIP */}
             <div className="vote-skip-box">
  <div className="vote-info">
    <button
      className={`vote-btn ${hasVoted ? "voted" : ""}`}
      onClick={voteSkip}
      disabled={hasVoted}
    >
      {hasVoted ? "✅ Voted" : "🙋 Vote Skip"}
    </button>

    <div className="vote-count">
      {skipVotes.votes} / {skipVotes.total} votes
    </div>
  </div>

  {/* PROGRESS BAR */}
 <div className="vote-progress">
    <div
      className="vote-progress-fill"
      style={{
        width:
          skipVotes.total > 0
            ? `${(skipVotes.votes / skipVotes.total) * 100}%`
            : "0%"
      }}
    />
  </div>
</div>


          
             {/* QUEUE */}
         <div className="room-queue">
            <h4>Up Next</h4>
            {queue.length === 0 && (
            <p className="queue-empty">Queue is empty</p>
            )}
            {queue.map((s, i) => (
        <div key={i} className="queue-item">
           <span>{i + 1}.</span>
        <div>
         <strong>{s.title}</strong>
          <p>{s.artist}</p>
       </div>
    </div>
  ))}
   </div>
            {/* CHAT */}
            <div className="chat-box">
              {messages.map((m, i) =>
                m.system ? (
                  <p key={i} className="system-msg">{m.text}</p>
                ) : (
                  <div key={i} className="chat-msg">
                    <strong>{m.user}</strong>: {m.message}
                    <span>{m.time}</span>
                  </div>
                )
              )}
            </div>

            {typingUser && <p className="typing">{typingUser} is typing...</p>}

            {/* EMOJI */}
            <div className="emoji-bar">
              {emojis.map((e) => (
                <span key={e} onClick={() => setMessage((m) => m + e)}>{e}</span>
              ))}
            </div>

            {/* INPUT */}
            <div className="chat-input">
              <input
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  socket.emit("typing", { roomId, user: name });
                }}
                placeholder="Type a message..."
              />
              <button onClick={sendMessage}>Send</button>
            </div>

            {/* USERS */}
            <div className="room-users">
              <h4>Online</h4>
              {users.map((u) => (
                <div key={u} className="room-user">
                  {u === host ? "👑" : "🟢"} {u}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default Room;
