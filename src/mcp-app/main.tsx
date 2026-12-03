import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./mcp-app.css";
import { McpWorkbenchApp } from "./McpWorkbenchApp";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <McpWorkbenchApp />
  </StrictMode>
);
