import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "./Link";
import { formatSlackDate } from "./parser";

/**
 * A date from a payload, as mrkdwn and rich text show it: formatted for whoever reads it, or its
 * fallback when there is no date to format.
 *
 * What it says depends on the moment ("Yesterday", a year that is left out) and on the zone, so a
 * page rendered on a server or stored in a cache can hold another text than the browser would give
 * it. React keeps the server's text when it hydrates, without an error, and the date is drawn again
 * right after if it should read otherwise.
 */
export function DateText({
  timestamp,
  format,
  fallback,
  url,
  timeZone,
  mark,
}: {
  timestamp: number;
  format: string;
  fallback?: string;
  url?: string;
  timeZone?: string;
  /** Highlights part of the text, which starts `from` characters into it. */
  mark?: (text: string, from: number) => ReactNode;
}) {
  // An invalid timestamp formats as "".
  const text = formatSlackDate(timestamp, format, { timeZone }) || fallback;
  const drawn = useRef<HTMLSpanElement>(null);
  const [draws, setDraws] = useState(0);
  // Only what a server rendered can differ here: React leaves its text as it is until the span is a
  // new one.
  useEffect(() => {
    if (drawn.current && drawn.current.textContent !== (text ?? "")) setDraws(1);
  }, [text]);

  const span = (
    <span
      key={draws}
      ref={drawn}
      className={url ? undefined : "sbk-mrkdwn__date"}
      suppressHydrationWarning
    >
      {mark && text ? mark(text, 0) : text}
    </span>
  );
  if (!url) return span;
  return (
    <Link className="sbk-link sbk-link--date" href={url} target="_blank" rel="noopener noreferrer">
      {span}
    </Link>
  );
}
