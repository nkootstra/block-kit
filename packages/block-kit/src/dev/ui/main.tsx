// The `block-kit dev` page, built into dist/dev-page.js. Its imports of React, the components
// (dist/index.js) and the transport (dist/transport.js) stay bare; the page's import map resolves
// them, to the installed React and to the package's own dist files.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { SHELL_CSS } from "./styles";

const style = document.createElement("style");
style.textContent = SHELL_CSS;
document.head.append(style);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
