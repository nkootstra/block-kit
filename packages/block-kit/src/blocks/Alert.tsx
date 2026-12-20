import type { ReactNode } from "react";
import { Text, type TextObject } from "../Text";
import type { BlockProps, Json } from "../types";

type AlertLevel = "default" | "info" | "warning" | "error" | "success";

const LEVELS = new Set<AlertLevel>(["default", "info", "warning", "error", "success"]);

// Every level's icon is our own drawing (20×20, `currentColor`), built from simple shapes (rounded
// bars, dots, a ring, a triangle and a check) and tuned by comparing their pixels with Slack's
// `c-alert__icon` in the reference snapshots (`extra/modal/alert`). None copies Slack's paths.
const RING = <circle cx="10" cy="10" r="8.2" stroke="currentColor" strokeWidth="1.55" />;

const WARNING_TRIANGLE = (
  <>
    <path
      d="M11.89 4.3L17.32 13.38Q19.45 16.95 15.25 16.95H4.75Q0.55 16.95 2.68 13.38L8.11 4.3Q10 1.5 11.89 4.3Z"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <rect x="9.25" y="6.8" width="1.5" height="4.9" rx="0.75" fill="currentColor" />
    <circle cx="10" cy="13.7" r="0.97" fill="currentColor" />
  </>
);

// One of the default logo's four arms: a rounded bar beside the middle and, across from its far end,
// a dot whose corner nearest the middle is square. The logo is this arm turned four times about the
// middle.
const LOGO_ARM = (
  <>
    <rect x="10.6" y="1" width="3.7" height="8.6" rx="1.85" />
    <rect x="5.7" y="1" width="3.7" height="3.7" rx="1.7" />
    <rect x="7.55" y="2.85" width="1.85" height="1.85" />
  </>
);

const ICONS: Record<AlertLevel, ReactNode> = {
  default: (
    <g fill="currentColor">
      {[0, 90, 180, 270].map((turn) => (
        <g key={turn} transform={`rotate(${turn} 10 10)`}>
          {LOGO_ARM}
        </g>
      ))}
    </g>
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
        d="M6.75 10.5L8.9 12.41L13.1 7.1"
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
