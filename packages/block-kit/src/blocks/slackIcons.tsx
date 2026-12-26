import type { ReactNode } from "react";
import { COPY_SHEETS } from "../icons";

/** Shapes drawn as Slack's outlined icons are: a line of about 1.5 units with round ends and corners. */
function Outline({ line = 1.5, children }: { line?: number; children: ReactNode }) {
  return (
    <g stroke="currentColor" strokeWidth={line} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </g>
  );
}

/** A hand with its thumb down; turned over, it's the thumb up. */
const THUMB_DOWN = (
  <Outline>
    <path d="M6.5 2.25H4.25A2 2 0 0 0 2.25 4.25V12.25H6.5ZM6.7 2.85L9.4 2.4Q11.4 2.1 13.8 2.5C15.6 2.8 16.6 4 17 5.6L17.9 9.6C18.2 11.2 17 12.3 15.6 12.1L12 11.55L13.3 15.4C13.7 16.7 12.9 17.85 11.8 17.85Q10.7 17.85 10.25 16.8Q9 13.9 6.7 12.3" />
  </Outline>
);

/**
 * Icons for the `slack_icon` names Slack's card can show, in a 20-unit box. Our own drawings, built
 * from simple shapes and tuned by comparing their pixels with Slack's in the reference snapshots
 * (`extra/fidelity/slack-icon/mixed`, `extra/fidelity/card/slack-icons`,
 * `extra/fidelity/card/slack-icons-more`); none copies Slack's. The ones in `tools/visual/src/iconFit`
 * have their numbers from there.
 */
export const SLACK_ICONS: Record<string, ReactNode> = {
  calendar: (
    <>
      <rect
        x="3.25"
        y="3.15"
        width="13.5"
        height="13.55"
        rx="1.45"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <rect x="3.25" y="6.05" width="13.5" height="1.45" fill="currentColor" />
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
      <rect x="3.25" y="5.76" width="13.5" height="11.99" rx="2.01" />
      <path d="M10 5.76V2.55" />
      <circle cx="10" cy="2.55" r="1.44" fill="currentColor" stroke="none" />
      <circle cx="8" cy="10" r="0.99" fill="currentColor" stroke="none" />
      <circle cx="12" cy="10" r="0.99" fill="currentColor" stroke="none" />
      <path d="M6.92 12.53H13.08A3.08 2.98 0 0 1 6.92 12.53Z" fill="currentColor" stroke="none" />
    </Outline>
  ),
  check: (
    <Outline>
      <path d="M3.25 10.35L7.05 15.75L16.75 4.25" />
    </Outline>
  ),
  // Slack draws `clipboard` and `copy` the same.
  clipboard: COPY_SHEETS,
  code: (
    <Outline>
      <path d="M4.95 6.75L1.75 10L4.95 13.25M15.05 6.75L18.25 10L15.05 13.25M11.85 3.9L8.15 16.1" />
    </Outline>
  ),
  email: (
    <Outline>
      <rect x="2.25" y="3.24" width="15.5" height="13.5" rx="2.02" />
      <path d="M5.25 6.78L10 11.25L14.75 6.78" />
    </Outline>
  ),
  file: (
    <Outline>
      <path d="M13.25 2.25H6A2.75 2.75 0 0 0 3.25 5V15A2.75 2.75 0 0 0 6 17.75H14A2.75 2.75 0 0 0 16.75 15V6.25L14.3 2.9Q13.8 2.25 13 2.25M11.75 4.75V7.25H14.25" />
    </Outline>
  ),
  flag: (
    <Outline>
      <path d="M3.25 17.75V3.18C7.52 1.27 8.7 2.66 10.2 3.22S13.36 5.23 16.75 3.38V13.37C12.48 15.16 11.3 13.77 10.2 13.21S6.64 11.2 3.25 13.17" />
    </Outline>
  ),
  folder: (
    <Outline>
      <path d="M2.25 11V5.2A2.95 2.95 0 0 1 5.2 2.25H7.2Q7.8 2.25 8.2 2.7L9.6 4.3Q10 4.75 10.6 4.75H14.8A2.95 2.95 0 0 1 17.75 7.7V14.8A2.95 2.95 0 0 1 14.8 17.75H5.2A2.95 2.95 0 0 1 2.25 14.8V11.2A2.95 2.95 0 0 1 5.2 8.25H14.8A2.95 2.95 0 0 1 17.75 11.2" />
    </Outline>
  ),
  gear: (
    <Outline>
      <path d="M8.8 1.9A8.19 8.19 0 0 1 11.2 1.9L11.59 3.52A1.23 1.23 0 0 0 13.46 4.29L14.88 3.42A8.19 8.19 0 0 1 16.58 5.12L15.71 6.54A1.23 1.23 0 0 0 16.48 8.41L18.1 8.8A8.19 8.19 0 0 1 18.1 11.2L16.48 11.59A1.23 1.23 0 0 0 15.71 13.46L16.58 14.88A8.19 8.19 0 0 1 14.88 16.58L13.46 15.71A1.23 1.23 0 0 0 11.59 16.48L11.2 18.1A8.19 8.19 0 0 1 8.8 18.1L8.41 16.48A1.23 1.23 0 0 0 6.54 15.71L5.12 16.58A8.19 8.19 0 0 1 3.42 14.88L4.29 13.46A1.23 1.23 0 0 0 3.52 11.59L1.9 11.2A8.19 8.19 0 0 1 1.9 8.8L3.52 8.41A1.23 1.23 0 0 0 4.29 6.54L3.42 5.12A8.19 8.19 0 0 1 5.12 3.42L6.54 4.29A1.23 1.23 0 0 0 8.41 3.52Z" />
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
      <circle cx="10" cy="6" r="0.98" fill="currentColor" stroke="none" />
      <path d="M10 9.25V14.22" />
    </Outline>
  ),
  key: (
    <Outline>
      <g transform="translate(7.14 12.83) rotate(45)">
        <path d="M1.74 -4.5914A4.91 4.91 0 1 1 -1.84 -4.5522V-12.4A1.79 1.79 0 0 1 1.74 -12.4V-11.14H3.29A1.07 1.07 0 0 1 4.36 -10.07V-9.83A1.07 1.07 0 0 1 3.29 -8.76H1.74Z" />
        <circle cx="0.09" cy="-0.01" r="1.81" />
      </g>
    </Outline>
  ),
  link: (
    <Outline>
      <path
        transform="rotate(-45 10 10)"
        d="M13.52 6.46H16.03a3.54 3.54 0 0 1 0 7.08H11.79A3.79 3.79 0 0 1 8 9.79"
      />
      <path
        transform="rotate(135 10 10)"
        d="M13.52 6.46H16.03a3.54 3.54 0 0 1 0 7.08H11.79A3.79 3.79 0 0 1 8 9.79"
      />
    </Outline>
  ),
  pin: (
    <Outline>
      <path
        d="M0 0V6.43M-5.94 0H5.94Q4.9 -4.22 2.33 -4.95L2.24 -7.92L4.08 -10.95Q4.33 -11.51 3.62 -11.51H-3.62Q-4.33 -11.51 -4.08 -10.95L-2.24 -7.92L-2.33 -4.95Q-4.9 -4.22 -5.94 0Z"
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
      <path d="M2.91 6.89A7.75 7.75 0 0 1 16.36 5.6M17.75 2.24V6.76H13.25" />
      <path
        d="M2.91 6.89A7.75 7.75 0 0 1 16.36 5.6M17.75 2.24V6.76H13.25"
        transform="rotate(180 10 10)"
      />
    </Outline>
  ),
  sparkle: (
    <Outline line={1.54}>
      <path d="M13 2.21C13.51 5.17 13.59 8.54 18.26 10C13.59 11.46 13.51 14.83 13 17.79C12.49 14.83 12.41 11.46 7.74 10C12.41 8.54 12.49 5.17 13 2.21Z" />
      <path
        d="M4 3.51Q4.17 5.31 5.97 5.48Q4.17 5.65 4 7.45Q3.83 5.65 2.03 5.48Q3.83 5.31 4 3.51ZM6.5 13.52Q6.67 15.32 8.47 15.49Q6.67 15.66 6.5 17.46Q6.33 15.66 4.53 15.49Q6.33 15.32 6.5 13.52Z"
        fill="currentColor"
        strokeWidth="1.04"
      />
    </Outline>
  ),
  star: (
    <Outline line={1.51}>
      <path d="M7.644 7.1711C8.477 2.5511 9.2846 2.09 10 2.09 10.7154 2.09 11.523 2.5511 12.356 7.1711C16.9194 6.5519 17.5987 7.1931 17.8198 7.8873 18.0408 8.5816 17.8606 9.5078 13.812 11.7439C15.7994 15.9812 15.4117 16.8386 14.8329 17.2677 14.2541 17.6967 13.3352 17.808 10 14.57C6.6648 17.808 5.7459 17.6967 5.1671 17.2677 4.5883 16.8386 4.2006 15.9812 6.188 11.7439C2.1394 9.5078 1.9592 8.5816 2.1802 7.8873 2.4013 7.1931 3.0806 6.5519 7.644 7.1711Z" />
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
      <path d="M7.25 4.24V3.25A1.5 1.5 0 0 1 8.75 1.75H11.25A1.5 1.5 0 0 1 12.75 3.25V4.24M2.75 7.26V5.75A1.51 1.51 0 0 1 4.26 4.24H15.74A1.51 1.51 0 0 1 17.25 5.75V7.26ZM4.25 7.26V16.25A1.52 1.52 0 0 0 5.77 17.77H14.23A1.52 1.52 0 0 0 15.75 16.25V7.26M8.25 10.24V14.76M11.75 10.24V14.76" />
    </Outline>
  ),
  bookmark: (
    <Outline>
      <path d="M10 13.3L5.95 17.3Q5 18 5 17V4.25A2 2 0 0 1 7 2.25H13A2 2 0 0 1 15 4.25V17Q15 18 14.05 17.3Z" />
    </Outline>
  ),
  call: (
    <Outline>
      <path d="M4.85 3.1Q5.5 2.55 6.25 3.1Q8 4.4 8.95 5.95Q9.3 6.6 8.9 7.1L7.65 8.35Q7.4 8.6 7.65 8.95Q9.1 10.95 11.15 12.3Q11.4 12.5 11.65 12.25L12.8 11.15Q13.45 10.6 14.1 11Q15.8 12.1 16.9 13.65Q17.3 14.3 16.85 14.95Q15.8 16.3 14.3 17.1Q13.6 17.4 12.8 17.2C8.12 16.15 3.65 10.45 2.83 7Q2.65 6.2 2.97 5.5Q3.6 4.25 4.85 3.1Z" />
    </Outline>
  ),
  "caret-left": (
    <Outline line={1.49}>
      <path d="M11.51 6.25L7.74 10L11.51 13.75" />
    </Outline>
  ),
  "caret-right": (
    <Outline>
      <path d="M8.25 6.25L12 10L8.25 13.75" />
    </Outline>
  ),
  comment: (
    <Outline>
      <path d="M13.75 16.78A7.75 7.75 0 1 1 16.78 13.75L17.75 17.75Z" />
    </Outline>
  ),
  compass: (
    <Outline>
      <circle cx="10" cy="10" r="8.25" />
      <path d="M12.95 7.01L8.92 8.92L7.05 12.99L11.08 11.08Z" strokeWidth="1.13" />
      <path d="M12.95 7.01L8.92 8.92L11.08 11.08Z" fill="currentColor" stroke="none" />
      <circle cx="10" cy="4.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="10" cy="15.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="4.5" cy="10" r="1" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="10" r="1" fill="currentColor" stroke="none" />
    </Outline>
  ),
  copy: COPY_SHEETS,
  cube: (
    <Outline>
      <path
        d="M7.75 5V3.65Q7.75 3.25 8.15 3.25H10.35Q10.75 3.25 10.75 3.65V5H13.25V3.65Q13.25 3.25 13.65 3.25H15.85Q16.25 3.25 16.25 3.65V5H17A1.25 1.25 0 0 1 18.25 6.25V11.25A1.25 1.25 0 0 1 17 12.5H7A1.25 1.25 0 0 1 5.75 11.25V6.25A1.25 1.25 0 0 1 7 5Z"
        strokeLinejoin="miter"
      />
      <path d="M2.85 8.5Q2.25 8.5 2.25 9.1V15.2A1.55 1.55 0 0 0 3.8 16.75H14A1.5 1.3 0 0 0 15.5 15.45" />
    </Outline>
  ),
  download: (
    <Outline line={1.49}>
      <path d="M10 3.98V12.96M5.99 9L10 12.96L14.01 9M6 15.99H14" />
    </Outline>
  ),
  edit: (
    <Outline>
      <path d="M2.25 17.75L3.7 12.25L13 2.95Q14.45 1.6 15.9 2.95L17.05 4.1Q18.4 5.5 17.05 6.95L7.8 16.3ZM11.5 4.45L15.55 8.5" />
    </Outline>
  ),
  "eye-closed": (
    <Outline>
      <path d="M2.25 7.75C3.9 11.2 6.7 13 10 13S16.1 11.2 17.75 7.75M10 13V15.25M7.1 12.8L6.45 14.45M13 12.8L13.68 14.45M4.6 11.2L3.3 12.8M15.4 11.15L16.78 12.75" />
    </Outline>
  ),
  "eye-open": (
    <Outline>
      <path d="M1.74 10C1.74 8.77 4.76 3.75 10 3.75S18.26 8.77 18.26 10C18.26 11.23 15.24 16.25 10 16.25S1.74 11.23 1.74 10Z" />
      <circle cx="10" cy="10" r="3.25" />
    </Outline>
  ),
  help: (
    <Outline>
      <circle cx="10" cy="10" r="8.25" />
      <path d="M7.7289 8.1885A2.41 2.41 0 0 1 12.507 8.7404C12.392 11.0376 10 10.12 10 10.81" />
      <path d="M10 10.81V12" strokeLinecap="butt" />
      <circle cx="10" cy="13.97" r="0.98" fill="currentColor" stroke="none" />
    </Outline>
  ),
  image: (
    <Outline>
      <rect x="1.75" y="2.75" width="16.5" height="14.5" rx="2.25" />
      <circle cx="8" cy="7" r="1.75" />
      <path d="M2 13.65L4.5 11.35Q5 10.95 5.5 11.35L8 13.52Q8.5 13.92 8.97 13.47L12.97 9.5Q13.5 9 14.05 9.52L18 13.65" />
    </Outline>
  ),
  map: (
    <Outline>
      <path d="M2.25 3.75Q2.25 3 2.9 3.4L6.9 5.4Q7.35 5.65 7.8 5.4L12.2 3.35Q12.65 3.15 13.1 3.35L17.3 5.3Q17.75 5.5 17.75 6V16.2Q17.75 16.95 17.1 16.6L13 14.5Q12.6 14.35 12.2 14.5L7.8 16.6Q7.35 16.85 6.9 16.6L2.7 14.7Q2.25 14.5 2.25 14ZM7.4 5.7V16.7M12.6 3.4V14.4" />
    </Outline>
  ),
  mobile: (
    <Outline>
      <rect x="4.75" y="1.75" width="10.5" height="16.5" rx="2" />
      <path d="M5 4.25H15M5 15.25H15" />
    </Outline>
  ),
  "new-window": (
    <Outline>
      <path d="M8.25 4.75H5.75A3 3 0 0 0 2.75 7.75V14.25A3 3 0 0 0 5.75 17.25H12.25A3 3 0 0 0 15.25 14.25V11.75" />
      <path d="M12.74 2.75H17.25V7.26M16.17 3.83L8.75 11.25" />
    </Outline>
  ),
  refine: (
    <Outline>
      <path d="M3.75 6.25H16.25M5.75 10.24H14.25M7.75 14.24H12.25" />
    </Outline>
  ),
  save: (
    <Outline>
      <path d="M6.5 6H5.25A2 2 0 0 0 3.25 8V15.75A2 2 0 0 0 5.25 17.75H14.75A2 2 0 0 0 16.75 15.75V8A2 2 0 0 0 14.75 6H13.4M10 2.25V13.75M7.05 10.8L10 13.75L12.95 10.8" />
    </Outline>
  ),
  screen: (
    <Outline>
      <rect x="2.25" y="3.01" width="15.5" height="10.46" rx="1" />
      <path d="M10 13.47V17M5 17H15" />
    </Outline>
  ),
  share: (
    <Outline>
      <path d="M6.5 8.75H5.25A2 2 0 0 0 3.25 10.75V15.75A2 2 0 0 0 5.25 17.75H14.75A2 2 0 0 0 16.75 15.75V10.75A2 2 0 0 0 14.75 8.75H13.35M9.93 13.5V2.25M6.6 5.55L9.93 2.25L13.05 5.55" />
    </Outline>
  ),
  "thumbs-down": THUMB_DOWN,
  "thumbs-up": <g transform="translate(-0.5 19.6) scale(1 -1)">{THUMB_DOWN}</g>,
  upload: (
    <Outline>
      <path d="M3.25 10.25V5.2A2.95 2.95 0 0 1 6.2 2.25H12.7Q13.75 2.25 14.4 3.1L16.3 5.65Q16.75 6.2 16.75 6.9V14.8A2.95 2.95 0 0 1 13.8 17.75H9.75M11.75 4.75V7.25H14.25M5.25 17.75V12.75M2.7 15.25L5.25 12.75L7.8 15.25" />
    </Outline>
  ),
  user: (
    <Outline>
      <path d="M10 2.76C12.13 2.76 13.77 4.5 13.77 6.56C13.77 8.73 12.08 11.1 10 11.1S6.23 8.73 6.23 6.56C6.23 4.5 7.87 2.76 10 2.76ZM4.51 17.25H15.49A1.7 1.7 0 0 0 17.18 15.17C16 12.6 13 11.28 10 11.28S4 12.6 2.82 15.17A1.7 1.7 0 0 0 4.51 17.25Z" />
    </Outline>
  ),
};
