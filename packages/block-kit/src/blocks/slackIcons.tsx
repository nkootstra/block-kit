import type { ReactNode } from "react";

/** Shapes drawn as Slack's outlined icons are: a 1.5 unit line with round ends and corners. */
function Outline({ children }: { children: ReactNode }) {
  return (
    <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </g>
  );
}

/**
 * Icons for the `slack_icon` names Slack's card can show, in a 20-unit box. Our own drawings, built
 * from simple shapes and tuned by comparing their pixels with Slack's in the reference snapshots
 * (`extra/fidelity/slack-icon/mixed`, `extra/fidelity/card/slack-icons`); none copies Slack's.
 */
export const SLACK_ICONS: Record<string, ReactNode> = {
  calendar: (
    <>
      <rect
        x="3.2"
        y="3.15"
        width="13.6"
        height="13.55"
        rx="1.45"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <rect x="3.2" y="6.05" width="13.6" height="1.4" fill="currentColor" />
      <rect x="9.37" y="8.64" width="1.26" height="1.26" fill="currentColor" />
      <rect x="12.6" y="8.64" width="1.26" height="1.26" fill="currentColor" />
      <rect x="6.14" y="11.14" width="1.26" height="1.26" fill="currentColor" />
      <rect x="9.37" y="11.14" width="1.26" height="1.26" fill="currentColor" />
      <rect x="12.6" y="11.14" width="1.26" height="1.26" fill="currentColor" />
      <rect x="6.14" y="13.64" width="1.26" height="1.26" fill="currentColor" />
      <rect x="9.37" y="13.64" width="1.26" height="1.26" fill="currentColor" />
      <rect x="12.6" y="13.64" width="1.26" height="1.26" fill="currentColor" />
    </>
  ),
  bug: (
    <>
      <path
        d="M4.61 11.2C4.61 8.14 7.02 5.66 10 5.66S15.39 8.14 15.39 11.2C14.89 14.63 12.98 16.74 10 16.74S5.11 14.63 4.61 11.2Z"
        stroke="currentColor"
        strokeWidth="1.52"
      />
      <path
        d="M7.61 6.59V4.3Q7.61 3.34 8.57 3.34H11.43Q12.39 3.34 12.39 4.3V6.59Z"
        fill="currentColor"
      />
      <path
        d="M9.27 3.34L7.97 1.98M10.73 3.34L12.03 1.98M5.41 8.61L3.33 5.97M14.59 8.61L16.67 5.97M5.03 10.76Q2.86 11.48 1.8 12.58M14.97 10.76Q17.14 11.48 18.2 12.58M5.22 15.06L3.72 17.58M14.78 15.06L16.28 17.58"
        stroke="currentColor"
        strokeWidth="1.69"
        strokeLinecap="round"
      />
    </>
  ),
  lightbulb: (
    <>
      <path
        d="M8.04 14.44V12.83L5.37 9.69A5.31 5.31 0 1 1 14.63 9.69L11.96 12.83V14.44Q11.96 15.25 11.15 15.25H8.85Q8.04 15.25 8.04 14.44Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M8.7 18.3H11.3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </>
  ),
  "star-filled": (
    <polygon
      points="10 3 12.1 7.55 17 8.21 13.33 11.58 14.64 16.89 10 14 5.36 16.89 6.67 11.58 3 8.21 7.9 7.55"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="3.15"
      strokeLinejoin="round"
    />
  ),
  warning: (
    <>
      <path
        d="M11.9 4.41L17.36 13.5Q19.5 17.05 15.23 17.05H4.78Q0.5 17.05 2.64 13.5L8.1 4.41Q10 1.25 11.9 4.41Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <rect x="9.25" y="6.7" width="1.5" height="5" rx="0.75" fill="currentColor" />
      <circle cx="10" cy="13.7" r="0.97" fill="currentColor" />
    </>
  ),
  rocket: (
    <g transform="translate(10.92 9) rotate(45)">
      <path
        d="M0 -9.09Q3.3 -6.53 3.25 -2.69V1.75Q4.25 2.2 4.93 3.41V5.93Q4.93 6.7 4.29 6.7Q0 5.55 -4.29 6.7Q-4.93 6.7 -4.93 5.93V3.41Q-4.25 2.2 -3.25 1.75V-2.69Q-3.3 -6.53 0 -9.09Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cy="-3.11" r="1.21" fill="currentColor" />
      <path
        d="M1.09 7.84C2.73 8.69 2.03 11.98 0.18 12.89C-1.8 11.62 -2.85 9.3 -0.93 7.83L-0.3 10.16Z"
        fill="currentColor"
      />
    </g>
  ),
  archive: (
    <Outline>
      <path d="M2.75 6.75Q2.25 6.75 2.25 6.3V4.95A2.7 2.7 0 0 1 4.95 2.25H15.05A2.7 2.7 0 0 1 17.75 4.95V6.3Q17.75 6.75 17.25 6.75Z" />
      <path d="M3.75 7V14.8A2.95 2.95 0 0 0 6.7 17.75H13.3A2.95 2.95 0 0 0 16.25 14.8V7M7.75 10.25H12.25" />
    </Outline>
  ),
  book: (
    <Outline>
      <path d="M16.75 17.75H6.12A2.87 2.87 0 0 1 6.12 12H14.75A2 2 0 0 0 16.75 10V4.25A2 2 0 0 0 14.75 2.25H6.2A2.95 2.95 0 0 0 3.25 5.2V14.9M8 5.25H12M6.75 15H15.75" />
    </Outline>
  ),
  bot: (
    <Outline>
      <rect x="3.25" y="5.75" width="13.5" height="12" rx="2" />
      <path d="M10 5.5V3" />
      <circle cx="10" cy="2.5" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="8" cy="10" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="10" r="1" fill="currentColor" stroke="none" />
      <path d="M7.4 12.95H12.6A2.6 2.1 0 0 1 7.4 12.95Z" fill="currentColor" strokeWidth="0.9" />
    </Outline>
  ),
  check: (
    <Outline>
      <path d="M3.25 10.35L7.05 15.75L16.75 4.25" />
    </Outline>
  ),
  clipboard: (
    <g stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
      <rect x="6.25" y="2.25" width="11.5" height="11.5" rx="1.5" />
      <path d="M4 6.25A1.75 1.75 0 0 0 2.25 8V16A1.75 1.75 0 0 0 4 17.75H12A1.75 1.75 0 0 0 13.75 16" />
    </g>
  ),
  code: (
    <Outline>
      <path d="M4.95 6.75L1.75 10L4.95 13.25M15.05 6.75L18.25 10L15.05 13.25M11.85 3.9L8.15 16.1" />
    </Outline>
  ),
  email: (
    <Outline>
      <rect x="2.25" y="3.25" width="15.5" height="13.5" rx="2" />
      <path d="M5.25 6.75L10 11.25L14.75 6.75" />
    </Outline>
  ),
  file: (
    <Outline>
      <path d="M13.25 2.25H6A2.75 2.75 0 0 0 3.25 5V15A2.75 2.75 0 0 0 6 17.75H14A2.75 2.75 0 0 0 16.75 15V6.25L14.3 2.9Q13.8 2.25 13 2.25M11.75 4.75V7.25H14.25" />
    </Outline>
  ),
  flag: (
    <Outline>
      <path d="M3.25 17.75V3.25C7.2 1.4 8.7 2.6 10 3.2S13.2 5.1 16.75 3.25V13.3C13.2 15.1 11.3 13.8 10 13.2S7.2 11.5 3.25 13.25" />
    </Outline>
  ),
  folder: (
    <Outline>
      <path d="M2.25 11V5.2A2.95 2.95 0 0 1 5.2 2.25H7.2Q7.8 2.25 8.2 2.7L9.6 4.3Q10 4.75 10.6 4.75H14.8A2.95 2.95 0 0 1 17.75 7.7V14.8A2.95 2.95 0 0 1 14.8 17.75H5.2A2.95 2.95 0 0 1 2.25 14.8V11.2A2.95 2.95 0 0 1 5.2 8.25H14.8A2.95 2.95 0 0 1 17.75 11.2" />
    </Outline>
  ),
  gear: (
    <Outline>
      <path d="M8.78 1.84A8.25 8.25 0 0 1 11.22 1.84L11.58 3.75A1.35 1.35 0 0 0 13.30 4.46L14.91 3.37A8.25 8.25 0 0 1 16.63 5.09L15.54 6.70A1.35 1.35 0 0 0 16.25 8.42L18.16 8.78A8.25 8.25 0 0 1 18.16 11.22L16.25 11.58A1.35 1.35 0 0 0 15.54 13.30L16.63 14.91A8.25 8.25 0 0 1 14.91 16.63L13.30 15.54A1.35 1.35 0 0 0 11.58 16.25L11.22 18.16A8.25 8.25 0 0 1 8.78 18.16L8.42 16.25A1.35 1.35 0 0 0 6.70 15.54L5.09 16.63A8.25 8.25 0 0 1 3.37 14.91L4.46 13.30A1.35 1.35 0 0 0 3.75 11.58L1.84 11.22A8.25 8.25 0 0 1 1.84 8.78L3.75 8.42A1.35 1.35 0 0 0 4.46 6.70L3.37 5.09A8.25 8.25 0 0 1 5.09 3.37L6.70 4.46A1.35 1.35 0 0 0 8.42 3.75Z" />
      <circle cx="10" cy="10" r="2.75" />
    </Outline>
  ),
  globe: (
    <Outline>
      <circle cx="10" cy="10" r="8.25" />
      <path d="M1.75 10H18.25M10 1.75A12.8 12.8 0 0 0 10 18.25A12.8 12.8 0 0 0 10 1.75" />
    </Outline>
  ),
  heart: (
    <Outline>
      <path d="M10 7.3C9.8 4.9 8.3 2.75 5.95 2.75C3.7 2.75 2.25 4.6 2.25 7.1C2.25 11.1 5.7 14.5 10 17.25C14.3 14.5 17.75 11.1 17.75 7.1C17.75 4.6 16.3 2.75 14.05 2.75C11.7 2.75 10.2 4.9 10 7.3Z" />
    </Outline>
  ),
  info: (
    <Outline>
      <circle cx="10" cy="10" r="8.25" />
      <circle cx="10" cy="6" r="1" fill="currentColor" stroke="none" />
      <path d="M10 9.25V14.25" />
    </Outline>
  ),
  key: (
    <Outline>
      <g transform="translate(7.15 12.87) rotate(45)">
        <path d="M1.72 -4.55A4.86 4.86 0 1 1 -1.72 -4.55V-12.3A1.72 1.72 0 0 1 1.72 -12.3V-11.2H3.1A1.2 1.2 0 0 1 3.1 -8.8H1.72Z" />
        <circle r="1.78" />
      </g>
    </Outline>
  ),
  link: (
    <Outline>
      <path
        d="M-3.52 2.5V0A3.52 3.52 0 0 1 3.52 0V4.4A3.52 3.52 0 0 1 -0.25 7.9"
        transform="translate(14.25 5.7) rotate(45)"
      />
      <g transform="rotate(180 10 10)">
        <path
          d="M-3.52 2.5V0A3.52 3.52 0 0 1 3.52 0V4.4A3.52 3.52 0 0 1 -0.25 7.9"
          transform="translate(14.25 5.7) rotate(45)"
        />
      </g>
    </Outline>
  ),
  pin: (
    <Outline>
      <path
        d="M0 0V6.55M-5.9 0H5.9Q4.7 -4.5 2.3 -5.2L2.25 -8.05L3.95 -10.85Q4.2 -11.35 3.65 -11.35H-3.65Q-4.2 -11.35 -3.95 -10.85L-2.25 -8.05L-2.3 -5.2Q-4.7 -4.5 -5.9 0Z"
        transform="translate(13.1 13.1) rotate(-45)"
      />
    </Outline>
  ),
  plus: (
    <Outline>
      <path d="M10 3.25V16.75M3.25 10H16.75" />
    </Outline>
  ),
  refresh: (
    <Outline>
      <path d="M2.95 6.75A7.8 7.8 0 0 1 16.65 5.95M17.75 2.25V6.75H13.25" />
      <path
        d="M2.95 6.75A7.8 7.8 0 0 1 16.65 5.95M17.75 2.25V6.75H13.25"
        transform="rotate(180 10 10)"
      />
    </Outline>
  ),
  sparkle: (
    <Outline>
      <path d="M13.00 2.20C13.80 7.10 14.80 9.20 18.25 10.00C14.80 10.80 13.80 12.90 13.00 17.80C12.20 12.90 11.20 10.80 7.75 10.00C11.20 9.20 12.20 7.10 13.00 2.20Z" />
      <path
        d="M4 3.5Q4.40 5.10 6 5.5Q4.40 5.90 4 7.5Q3.60 5.90 2 5.5Q3.60 5.10 4 3.5ZM6.5 13.5Q6.90 15.10 8.5 15.5Q6.90 15.90 6.5 17.5Q6.10 15.90 4.5 15.5Q6.10 15.10 6.5 13.5Z"
        fill="currentColor"
        strokeWidth="1"
      />
    </Outline>
  ),
  star: (
    <Outline>
      <path d="M7.66 7.33Q8.33 3.32 9.30 2.60Q10.00 2.00 10.70 2.60Q11.67 3.32 12.34 7.33L12.34 7.33Q16.17 6.84 17.13 7.52Q17.89 7.99 17.55 8.81Q17.17 9.92 13.79 11.78L13.79 11.78Q15.71 15.51 15.34 16.69Q15.12 17.60 14.19 17.53Q12.95 17.51 10.00 14.53L10.00 14.53Q7.05 17.51 5.81 17.53Q4.88 17.60 4.66 16.69Q4.29 15.51 6.21 11.78L6.21 11.78Q2.83 9.92 2.45 8.81Q2.11 7.99 2.87 7.52Q3.83 6.84 7.66 7.33Z" />
    </Outline>
  ),
  tag: (
    <Outline>
      <path d="M10 2.15L4.62 6.68Q4.25 7 4.25 7.45V16.5A1.25 1.25 0 0 0 5.5 17.75H14.5A1.25 1.25 0 0 0 15.75 16.5V7.45Q15.75 7 15.38 6.68Z" />
      <circle cx="10" cy="7.1" r="1.5" fill="currentColor" stroke="none" />
      <path d="M7.75 11.8H12.25M7.75 14.3H12.25" />
    </Outline>
  ),
  trash: (
    <Outline>
      <path d="M7.3 4.25V3.25A1.5 1.5 0 0 1 8.8 1.75H11.2A1.5 1.5 0 0 1 12.7 3.25V4.25M2.75 7.25V5.75A1.5 1.5 0 0 1 4.25 4.25H15.75A1.5 1.5 0 0 1 17.25 5.75V7.25ZM4.25 7.25V16.25A1.5 1.5 0 0 0 5.75 17.75H14.25A1.5 1.5 0 0 0 15.75 16.25V7.25M8.25 10.25V14.75M11.75 10.25V14.75" />
    </Outline>
  ),
};
