import { io } from "socket.io-client";

const DEFAULT_URL = "http://localhost:5000";
const SOCKET_URL =
  typeof window !== "undefined"
    ? import.meta.env.VITE_SOCKET_URL ||
      `${window.location.protocol}//${window.location.hostname}:5000`
    : DEFAULT_URL;

const socket = io(SOCKET_URL, {
  path: "/socket.io",
  transports: ["polling"],
  withCredentials: true,
});

export default socket;
