import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { ThemeProvider } from "./context/ThemeContext";
import "./styles/global.css";

// In dev, force localhost to HTTP to avoid mixed/invalid TLS during websocket connections.
if (
  import.meta.env.DEV &&
  window?.location?.protocol === "https:" &&
  window?.location?.hostname === "localhost"
) {
  const target = `http://${window.location.host}${window.location.pathname}${window.location.search}${window.location.hash}`;
  window.location.replace(target);
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <ThemeProvider>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </ThemeProvider>
);
