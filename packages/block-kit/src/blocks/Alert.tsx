import type { ReactNode } from "react";
import { Text, type TextObject } from "../Text";
import type { BlockProps, Json } from "../types";

type AlertLevel = "default" | "info" | "warning" | "error" | "success";

const LEVELS = new Set<AlertLevel>(["default", "info", "warning", "error", "success"]);

// The info, warning and success icons are our own drawings (20×20, `currentColor`), built from
// simple shapes and tuned by comparing their pixels with Slack's `c-alert__icon` in the reference
// snapshots (`extra/modal/alert`). They share the check and exclamation of the plan and task card
// status icons. The default level's icon is still Slack's logo, copied from the Builder, until we
// decide how to replace it.
const RING = <circle cx="10" cy="10" r="8.2" stroke="currentColor" strokeWidth="1.55" />;

const WARNING_TRIANGLE = (
  <>
    <path
      d="M11.89 4.27L17.32 13.38Q19.45 16.95 15.2 16.95H4.8Q0.55 16.95 2.68 13.38L8.11 4.27Q10 1.1 11.89 4.27Z"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <rect x="9.25" y="6.8" width="1.5" height="4.9" rx="0.75" fill="currentColor" />
    <circle cx="10" cy="13.7" r="0.97" fill="currentColor" />
  </>
);

const ICONS: Record<AlertLevel, ReactNode> = {
  default: (
    <path
      fill="currentColor"
      d="M9.52 4.8V2.9q0-.51-.26-.95a1.8 1.8 0 0 0-.69-.69A1.8 1.8 0 0 0 7.62 1q-.51 0-.95.26a2 2 0 0 0-.69.7q-.25.43-.25.94 0 .52.25.96.26.43.69.69.44.25.95.25zm2.85 4.73a1.9 1.9 0 0 1-.96-.25 2 2 0 0 1-.69-.69 1.9 1.9 0 0 1-.25-.96V2.9q0-.51.25-.95.26-.44.69-.69.44-.26.96-.26.51 0 .94.26.43.25.68.69.26.44.26.95v4.73q0 .52-.26.96a1.84 1.84 0 0 1-1.62.94M9.53 7.62q0 .52-.26.96a1.9 1.9 0 0 1-.69.69q-.43.25-.95.25H2.9q-.51 0-.95-.25a2 2 0 0 1-.7-.69A1.9 1.9 0 0 1 1 7.62q0-.51.26-.94.26-.44.69-.69.44-.26.95-.26h4.73q.52 0 .95.26.44.25.69.69.26.43.26.94m5.67 1.9h1.9q.51 0 .95-.25.44-.26.69-.69.26-.44.26-.96 0-.51-.26-.94a1.9 1.9 0 0 0-.7-.69q-.43-.26-.94-.26-.52 0-.96.26a1.9 1.9 0 0 0-.69.69q-.25.43-.25.94zM2.9 14.25a1.9 1.9 0 0 1-.95-.25 2 2 0 0 1-.7-.69Q1 12.88 1 12.37a1.86 1.86 0 0 1 .95-1.64q.44-.26.95-.26h1.9v1.9q0 .51-.26.94a1.9 1.9 0 0 1-.69.69q-.43.25-.95.25m4.72-3.78q.52 0 .95.26.44.25.69.69.26.43.26.95v4.73q0 .51-.26.95a1.8 1.8 0 0 1-.69.69q-.43.26-.95.26-.51 0-.95-.26a2 2 0 0 1-.69-.7q-.25-.43-.25-.94v-4.73q0-.52.25-.95.26-.44.69-.69.44-.26.95-.26m2.85 1.9q0-.52.25-.95.26-.44.69-.69.44-.26.96-.26h4.73q.51 0 .95.26.44.25.69.69.26.43.26.95 0 .51-.26.94a1.9 1.9 0 0 1-.69.69 1.9 1.9 0 0 1-.95.25h-4.73a1.9 1.9 0 0 1-.96-.25 2 2 0 0 1-.69-.69q-.25-.43-.25-.94m0 2.83v1.9q0 .51.25.95.26.44.69.69.44.26.96.26.51 0 .94-.26.43-.25.68-.69.26-.44.26-.95 0-.52-.26-.95a1.83 1.83 0 0 0-.68-.69q-.43-.26-.94-.26z"
    />
  ),
  info: (
    <>
      {RING}
      <circle cx="10" cy="6.05" r="0.97" fill="currentColor" />
      <rect x="9.25" y="8.55" width="1.5" height="6.4" rx="0.75" fill="currentColor" />
    </>
  ),
  warning: WARNING_TRIANGLE,
  error: WARNING_TRIANGLE,
  success: (
    <>
      {RING}
      <path
        d="M6.75 10.5L8.9 12.35L13.1 7.1"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
};

/**
 * Slack only accepts `alert` in modals; like the other blocks it renders on any surface here, so
 * a payload previews the same wherever it's placed. An unknown `level` falls back to `default`.
 */
export function Alert({ block }: BlockProps) {
  const json = block as Json;
  const level: AlertLevel = LEVELS.has(json.level as AlertLevel)
    ? (json.level as AlertLevel)
    : "default";
  const text = json.text as TextObject | undefined;

  return (
    <div className={`sbk-alert sbk-alert--${level}`} role={level === "error" ? "alert" : "status"}>
      <svg
        className="sbk-alert__icon"
        viewBox="0 0 20 20"
        width="20"
        height="20"
        fill="none"
        aria-hidden="true"
      >
        {ICONS[level]}
      </svg>
      <span className="sbk-alert__message">{text ? <Text text={text} /> : null}</span>
    </div>
  );
}
