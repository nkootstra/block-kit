import { useEffect, useRef, useState } from "react";
import { PIXELS } from "../lib/proof";

/** One optimised image, as Astro's getImage() gives it. */
export interface ProofImage {
  src: string;
  srcSet: string;
  width: number;
  height: number;
}

/** Slack's capture, ours and their pixel diff, in one of Slack's themes. */
export interface ProofSet {
  slack: ProofImage;
  ours: ProofImage;
  diff: ProofImage;
}

type Theme = "light" | "dark";

const format = (n: number) => n.toLocaleString("en-US");

function Images({ set, theme, diffOn }: { set: ProofSet; theme: Theme; diffOn: boolean }) {
  return (
    <div className="compare__set" data-compare-theme={theme}>
      <img
        src={set.slack.src}
        srcSet={set.slack.srcSet}
        width={set.slack.width}
        height={set.slack.height}
        alt={`Slack's own rendering of a deploy approval message, in its ${theme} theme`}
      />
      <div className="compare__top">
        <img
          src={set.ours.src}
          srcSet={set.ours.srcSet}
          width={set.ours.width}
          height={set.ours.height}
          alt="The same message rendered by block-kit"
          hidden={diffOn}
        />
        <img
          src={set.diff.src}
          srcSet={set.diff.srcSet}
          width={set.diff.width}
          height={set.diff.height}
          alt="Pixel difference between the two renderings"
          hidden={!diffOn}
        />
      </div>
    </div>
  );
}

/**
 * "Check it against Slack": Slack's capture of a message and block-kit's, with a divider to drag
 * between them, their pixel diff, and a choice of Slack's two themes. It holds still until the
 * reader does something.
 */
export default function CompareDemo({ light, dark }: { light: ProofSet; dark: ProofSet }) {
  const compareRef = useRef<HTMLDivElement>(null);
  const rangeRef = useRef<HTMLInputElement>(null);
  const [diffOn, setDiffOn] = useState(false);
  /** The Slack theme the reader picked; until then the captures follow the page's theme. */
  const [slackTheme, setSlackTheme] = useState<Theme | null>(null);
  const [pageTheme, setPageTheme] = useState<Theme>("light");

  useEffect(() => {
    const root = document.documentElement;
    const read = () => setPageTheme(root.dataset.theme === "dark" ? "dark" : "light");
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);

  // The reader's input: native listeners, so a value set from outside React (a test, an extension)
  // and its `input` event move the divider too.
  useEffect(() => {
    const el = compareRef.current;
    const range = rangeRef.current;
    if (!el || !range) return;
    /** Puts the divider at `percent`: exactly where a pointer is, rounded for the range. */
    const setSplit = (percent: number) => {
      const exact = Math.min(100, Math.max(0, percent));
      el.style.setProperty("--split", `${exact}%`);
      const value = Math.round(exact);
      range.value = String(value);
      range.setAttribute("aria-valuetext", `${value}% Slack, ${100 - value}% block-kit`);
    };
    const fromPointer = (event: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      setSplit(((event.clientX - rect.left) / rect.width) * 100);
    };
    const onInput = () => setSplit(Number(range.value));
    const onDown = (event: PointerEvent) => {
      el.setPointerCapture(event.pointerId);
      el.toggleAttribute("data-dragging", true);
      // A touch may be the start of a vertical scroll, which the browser cancels the pointer for
      // (touch-action: pan-y), so only a move drags. A mouse or pen click jumps there.
      if (event.pointerType !== "touch") fromPointer(event);
    };
    const onMove = (event: PointerEvent) => {
      if (el.hasPointerCapture(event.pointerId)) fromPointer(event);
    };
    // Released, cancelled or taken by a scroll: the capture ends either way.
    const onRelease = () => el.removeAttribute("data-dragging");
    range.addEventListener("input", onInput);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("lostpointercapture", onRelease);
    return () => {
      range.removeEventListener("input", onInput);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("lostpointercapture", onRelease);
    };
  }, []);

  return (
    <div className="compare-demo" data-slack-theme={slackTheme ?? undefined}>
      <div className="frame compare__frame">
        <div className="compare__head">
          <span className="compare__badge">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="8" cy="8" r="8" fill="currentColor" />
              <path
                d="M4.5 8.2l2.3 2.3 4.7-4.8"
                stroke="var(--frame-bg)"
                strokeWidth="1.8"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>
              <b>{format(PIXELS)}</b> of {format(PIXELS)} pixels match Slack
            </span>
          </span>
          <div className="segmented" role="group" aria-label="Slack theme">
            {(["light", "dark"] as const).map((theme) => (
              <button
                key={theme}
                type="button"
                data-slack-theme-option={theme}
                aria-pressed={(slackTheme ?? pageTheme) === theme}
                onClick={() => setSlackTheme(theme)}
              >
                {theme === "light" ? "Light" : "Dark"}
              </button>
            ))}
          </div>
        </div>
        {/* Drag anywhere on it; the range inside takes the keyboard and assistive tech. */}
        <div className="compare" ref={compareRef} data-compare>
          {/* PNG, never a lossy format: this section is about matching pixels. One set per
              Slack theme; the stylesheet shows the one in use. */}
          <Images set={light} theme="light" diffOn={diffOn} />
          <Images set={dark} theme="dark" diffOn={diffOn} />
          <div className="compare__line" aria-hidden="true">
            <span className="compare__handle" />
          </div>
          <label htmlFor="split" className="sr-only">
            Divider
          </label>
          <input
            ref={rangeRef}
            id="split"
            className="compare__range"
            type="range"
            min="0"
            max="100"
            defaultValue="50"
            aria-valuetext="50% Slack, 50% block-kit"
            data-compare-range
          />
        </div>
        {/* Which side is which, under the edge it names. */}
        <div className="compare__sides" aria-hidden="true">
          <span>← Slack</span>
          <span>{diffOn ? "Difference" : "block-kit"} →</span>
        </div>
      </div>
      <div className="compare__controls">
        <p className="compare__caption">
          <span data-compare-theme="light">Captured in Slack's light theme.</span>
          <span data-compare-theme="dark">Captured in Slack's dark theme.</span>
        </p>
        <button
          type="button"
          className="ghost"
          aria-pressed={diffOn}
          aria-describedby="compare-note"
          data-compare-diff
          onClick={() => setDiffOn((on) => !on)}
        >
          Difference
        </button>
      </div>
      <p className="compare__note" id="compare-note" hidden={!diffOn}>
        Red would mark pixels that differ from Slack, yellow the ones that differ only in
        anti-aliasing. Here there are none.
      </p>
    </div>
  );
}
