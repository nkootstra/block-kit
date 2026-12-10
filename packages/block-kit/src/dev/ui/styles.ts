/**
 * The emulator's own chrome around the package's components: sidebar, header, composer and the
 * activity log. Colours come from the package's tokens, so dark mode follows the system as the
 * blocks do.
 */
export const SHELL_CSS = `
html, body, #root { height: 100%; margin: 0; }
body {
  background: var(--sbk-bg, #fff);
  color: var(--sbk-text, #1d1c1d);
  font-family: var(--sbk-font, system-ui, sans-serif);
  font-size: 15px;
}
.bkd-loading { padding: 24px; }
.bkd-shell {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr) 340px;
  height: 100%;
}
.bkd-sidebar {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 12px 8px;
  background: #3f0e40;
  color: #cfc3cf;
}
.bkd-team { padding: 4px 8px 12px; color: #fff; font-weight: 900; font-size: 18px; }
.bkd-section { padding: 12px 8px 4px; font-size: 13px; opacity: 0.8; }
.bkd-nav {
  all: unset;
  padding: 4px 12px;
  border-radius: 6px;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bkd-nav:hover { background: rgba(255, 255, 255, 0.1); }
.bkd-nav[aria-current="page"] { background: #1164a3; color: #fff; }
.bkd-nav:focus-visible, .bkd-link:focus-visible { outline: 2px solid #fff; }
.bkd-sidebar__foot { margin-top: auto; padding: 8px; }
.bkd-link { all: unset; cursor: pointer; font-size: 13px; text-decoration: underline; }
.bkd-main { display: flex; flex-direction: column; min-height: 0; border-right: 1px solid var(--sbk-border, #ddd); }
.bkd-header {
  display: flex;
  align-items: center;
  gap: 16px;
  min-height: 49px;
  padding: 0 20px;
  border-bottom: 1px solid var(--sbk-border, #ddd);
}
.bkd-header h1 { margin: 0; font-size: 18px; font-weight: 900; }
.bkd-tabs { display: flex; gap: 4px; }
.bkd-tabs button {
  all: unset;
  padding: 6px 10px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 14px;
}
.bkd-tabs button[aria-selected="true"] { box-shadow: inset 0 -2px 0 #1264a3; font-weight: 700; }
.bkd-tabs button:focus-visible { outline: 2px solid #1264a3; }
.bkd-banner {
  margin: 12px 20px 0;
  padding: 10px 12px;
  border-radius: 6px;
  background: #fdf1d9;
  color: #6b4500;
  font-size: 14px;
}
.bkd-banner--lost { background: #fbe3e9; color: #8a0d2e; }
.bkd-messages { flex: 1; overflow-y: auto; padding: 12px 0; }
.bkd-messages .sbk-message { padding-left: 20px; padding-right: 20px; }
.bkd-thread { margin-left: 56px; border-left: 2px solid var(--sbk-border, #ddd); }
.bkd-home { flex: 1; overflow-y: auto; }
.bkd-empty { margin: 16px 20px; color: var(--sbk-muted, #616061); font-size: 14px; }
.bkd-composer {
  display: flex;
  gap: 8px;
  margin: 0 20px 20px;
  padding: 8px;
  border: 1px solid var(--sbk-border, #ccc);
  border-radius: 8px;
}
.bkd-composer textarea {
  flex: 1;
  resize: none;
  border: 0;
  outline: 0;
  background: transparent;
  color: inherit;
  font: inherit;
}
.bkd-composer button {
  align-self: flex-end;
  padding: 6px 12px;
  border: 0;
  border-radius: 6px;
  background: #007a5a;
  color: #fff;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
.bkd-composer button:disabled { opacity: 0.4; cursor: default; }
.bkd-activity { overflow-y: auto; padding: 12px 16px; font-size: 13px; }
.bkd-activity h2 { margin: 4px 0 8px; font-size: 15px; }
.bkd-activity ol { margin: 0; padding: 0; list-style: none; }
.bkd-activity li { border-bottom: 1px solid var(--sbk-border, #eee); }
.bkd-activity summary {
  display: grid;
  grid-template-columns: 48px 1fr;
  gap: 0 8px;
  padding: 6px 0;
  cursor: pointer;
  list-style: none;
}
.bkd-activity summary::-webkit-details-marker { display: none; }
.bkd-dir { color: var(--sbk-muted, #616061); }
.bkd-name { font-weight: 700; font-family: var(--sbk-font-mono, monospace); }
.bkd-summary { grid-column: 2; color: var(--sbk-muted, #616061); overflow-wrap: anywhere; }
.bkd-activity li[data-ok="false"] .bkd-summary { color: #e01e5a; }
.bkd-activity h3 { margin: 8px 0 4px; font-size: 12px; }
.bkd-activity pre {
  margin: 0 0 8px;
  padding: 8px;
  max-height: 320px;
  overflow: auto;
  border-radius: 4px;
  background: var(--sbk-code-bg, #f8f8f8);
  font-size: 12px;
}
code { font-family: var(--sbk-font-mono, monospace); font-size: 0.9em; }
@media (max-width: 900px) {
  .bkd-shell { grid-template-columns: 1fr; grid-template-rows: auto minmax(0, 1fr) auto; }
  .bkd-sidebar { flex-direction: row; flex-wrap: wrap; align-items: center; }
  .bkd-section, .bkd-sidebar__foot { display: none; }
  .bkd-activity { max-height: 30vh; border-top: 1px solid var(--sbk-border, #ddd); }
}
`;
