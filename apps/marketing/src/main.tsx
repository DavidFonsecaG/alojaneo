import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
// Self-hosted Inter (variable) for body text — bundled by Vite, no external calls.
import "@fontsource-variable/inter";
// Nunito (700/800) for the Alojaneo wordmark and display headings.
import "@fontsource/nunito/latin-700.css";
import "@fontsource/nunito/latin-800.css";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
