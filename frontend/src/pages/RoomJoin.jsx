import { useState } from "react";
import { useNavigate } from "react-router-dom";
import "../styles/room.css";

const ROOM_SESSION_EVENT = "room-session-updated";
const API_ROOT = String(import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");
const API_BASE = API_ROOT.endsWith("/api") ? API_ROOT : `${API_ROOT}/api`;

const RoomJoin = () => {
  const [roomName, setRoomName] = useState("");
  const [error, setError] = useState("");

  const navigate = useNavigate();
  const user = JSON.parse(localStorage.getItem("user"));

  if (!user) {
    return <p>Please login first</p>;
  }

  const normalize = (name) => name.trim().toLowerCase();

  const createRoom = async () => {
    if (!roomName.trim()) {
      setError("Enter a room name");
      return;
    }

    const fixedRoom = normalize(roomName);

    try {
      const res = await fetch(`${API_BASE}/room/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomName: fixedRoom })
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to create room");
        return;
      }

      localStorage.removeItem("roomExitRequested");
      localStorage.setItem("roomSession", fixedRoom);
      if (data?.roomId) {
        localStorage.setItem("roomSessionId", String(data.roomId));
      } else {
        localStorage.removeItem("roomSessionId");
      }
      window.dispatchEvent(new Event(ROOM_SESSION_EVENT));
      const nextPath = data?.roomId
        ? `/room/${fixedRoom}/${data.roomId}`
        : `/room/${fixedRoom}`;
      navigate(nextPath);
    } catch (err) {
      console.error(err);
      setError("Server not reachable");
    }
  };

  const joinRoom = async () => {
    if (!roomName.trim()) {
      setError("Enter room name");
      return;
    }

    const fixedRoom = normalize(roomName);
    try {
      const response = await fetch(
        `${API_BASE}/room/by-name/${encodeURIComponent(fixedRoom)}`
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(payload?.error || "Room not found");
        return;
      }

      const resolvedRoomName = String(payload?.roomName || fixedRoom)
        .trim()
        .toLowerCase();
      const resolvedRoomId = String(payload?.roomId || "").trim();

      localStorage.removeItem("roomExitRequested");
      localStorage.setItem("roomSession", resolvedRoomName);
      if (resolvedRoomId) {
        localStorage.setItem("roomSessionId", resolvedRoomId);
      } else {
        localStorage.removeItem("roomSessionId");
      }
      window.dispatchEvent(new Event(ROOM_SESSION_EVENT));

      navigate(
        resolvedRoomId
          ? `/room/${resolvedRoomName}/${resolvedRoomId}`
          : `/room/${resolvedRoomName}`
      );
    } catch (err) {
      console.error(err);
      setError("Server not reachable");
    }
  };

  return (
    <div className="room-page room-join">
      <div className="room-box">
        <h2 className="room-title">Create or Join Room</h2>

        <p className="room-join-subtitle">
          Enter a room name to start a new room or join an existing one.
        </p>

        <input
          className="room-input"
          placeholder="Enter room name"
          value={roomName}
          onChange={(e) => {
            setRoomName(e.target.value);
            if (error) setError("");
          }}
        />

        {error && <p className="room-error">{error}</p>}

        <div className="room-actions">
          <button className="room-btn primary" onClick={createRoom}>
            Create Room
          </button>

          <button className="room-btn secondary" onClick={joinRoom}>
            Join Room
          </button>
        </div>
      </div>
    </div>
  );
};

export default RoomJoin;
