import { own } from "../payloadValues";

/** Status glyphs shared by the plan/task_card blocks, matching Slack's status iconography. */
export type TaskStatus = "complete" | "in_progress" | "pending" | "error" | string;

/**
 * Slack's `c-infinite_spinner`: two stacked arcs (head + tail) rotating on slightly different
 * easing curves, so the arc appears to stretch and shrink as it spins.
 */
export function SpinnerIcon({
  size = 12,
  className = "sbk-status-icon sbk-status-icon--spinner",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={`${className} sbk-spinner`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg className="sbk-spinner__arc" viewBox="0 0 100 100">
        <circle className="sbk-spinner__bg" cx="50%" cy="50%" r="35" />
        <circle className="sbk-spinner__path" cx="50%" cy="50%" r="35" />
      </svg>
      <svg className="sbk-spinner__arc sbk-spinner__tail" viewBox="0 0 100 100">
        <circle className="sbk-spinner__path" cx="50%" cy="50%" r="35" />
      </svg>
    </span>
  );
}

/** Slack's outline check-circle, 13px on the toggle bar. */
export function CheckCircleIcon({ size = 13 }: { size?: number }) {
  return (
    <svg
      className="sbk-status-icon sbk-status-icon--complete"
      viewBox="0 0 20 20"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M10 2.5a7.5 7.5 0 1 1 0 15 7.5 7.5 0 0 1 0-15M10 19a9 9 0 1 0 0-18 9 9 0 0 0 0 18m3.636-12.372a.75.75 0 0 0-1.058.087l-4.125 4.862-1.14-1.61a.75.75 0 0 0-1.225.867l1.7 2.4a.75.75 0 0 0 1.184.051l4.75-5.6a.75.75 0 0 0-.086-1.057"
      />
    </svg>
  );
}

/**
 * Slack's `ai-sparkle-filled`, 12px: what a running plan, step or task card shows. Its colour pulses
 * (see Plan.css), so it sits in a span that carries the animation, as Slack's does.
 */
export function SparkleIcon({ size = 12 }: { size?: number }) {
  return (
    <span
      className="sbk-status-icon sbk-status-icon--sparkle"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 20 20" width={size} height={size} fill="currentColor">
        <path d="m13.141 10.421-2.405 1.2a3.73 3.73 0 0 0-1.67 1.668l-1.2 2.405a.465.465 0 0 1-.833 0l-1.2-2.405a3.73 3.73 0 0 0-1.67-1.667l-2.405-1.2a.465.465 0 0 1 0-.833l2.405-1.2a3.73 3.73 0 0 0 1.67-1.668l1.2-2.404a.465.465 0 0 1 .833 0l1.2 2.404a3.73 3.73 0 0 0 1.67 1.668l2.405 1.2a.465.465 0 0 1 0 .832m5.247 5.347-1.03-.517a1.6 1.6 0 0 1-.716-.715l-.518-1.03a.2.2 0 0 0-.357 0l-.518 1.03a1.6 1.6 0 0 1-.715.715l-1.031.517a.199.199 0 0 0 0 .358l1.03.517c.312.152.56.407.716.715l.518 1.03a.2.2 0 0 0 .357 0l.518-1.03a1.6 1.6 0 0 1 .715-.715l1.031-.517a.199.199 0 0 0 0-.358m0-11.894-1.03-.517a1.6 1.6 0 0 1-.716-.715l-.518-1.03a.2.2 0 0 0-.357 0l-.518 1.03a1.6 1.6 0 0 1-.715.715l-1.031.517a.2.2 0 0 0 0 .358l1.03.517c.312.152.56.407.716.715l.518 1.03a.2.2 0 0 0 .357 0l.518-1.03a1.6 1.6 0 0 1 .715-.715l1.031-.517a.2.2 0 0 0 0-.358" />
      </svg>
    </span>
  );
}

/** Slack's warning triangle for a failed task. */
export function ErrorIcon({ size = 13 }: { size?: number }) {
  return (
    <svg
      className="sbk-status-icon sbk-status-icon--error"
      viewBox="0 0 20 20"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M7.712 3.542c1.02-1.723 3.556-1.723 4.576 0l6.1 10.303c1.043 1.76-.28 3.905-2.287 3.905H3.9c-2.008 0-3.331-2.144-2.288-3.905zM10 12.75a1 1 0 1 0 0 2 1 1 0 0 0 0-2m0-6a.75.75 0 0 0-.75.75V11a.75.75 0 0 0 1.5 0V7.5a.75.75 0 0 0-.75-.75"
      />
    </svg>
  );
}

/** The 5px dot Slack's plan timeline puts on a finished or waiting step. */
export function DotIcon({ status }: { status: TaskStatus }) {
  return (
    <svg
      className={`sbk-status-icon sbk-status-icon--dot${status === "complete" ? " sbk-status-icon--dot-complete" : ""}`}
      viewBox="0 0 20 20"
      width={5}
      height={5}
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M19 10a9 9 0 1 1-18 0 9 9 0 0 1 18 0" />
    </svg>
  );
}

/** How a status reads aloud. The icons are hidden from assistive technology, so this stands in. */
const STATUS_LABELS: Record<string, string> = {
  complete: "complete",
  in_progress: "in progress",
  pending: "pending",
  error: "failed",
};

/**
 * A status as text that only screen readers get, set after a title (", in progress"), so a toggle
 * or task header is announced with the state its icon shows. An unknown status says nothing.
 */
export function StatusText({ status, id }: { status: TaskStatus; id?: string }) {
  const label = own(STATUS_LABELS, status);
  if (!label) return null;
  // With an `id`, it's the description a control points at (aria-describedby), not part of a name.
  return (
    <span className="sbk-visually-hidden" id={id}>
      {id ? label : `, ${label}`}
    </span>
  );
}

/** The glyph on a toggle bar (the plan's or a task_card's): check, warning or sparkle. */
export function StatusIcon({ status }: { status: TaskStatus }) {
  if (status === "complete") return <CheckCircleIcon />;
  if (status === "error") return <ErrorIcon />;
  return <SparkleIcon />;
}

/** Whether a toggle bar shows its status as still running, so its title shimmers as Slack's does. */
export function isRunning(status: TaskStatus): boolean {
  return status !== "complete" && status !== "error";
}

/** One step on the plan's timeline: a dot once finished or while waiting, else as on the toggle. */
export function TimelineIcon({ status }: { status: TaskStatus }) {
  if (status === "in_progress") return <SparkleIcon />;
  if (status === "error") return <ErrorIcon />;
  return <DotIcon status={status} />;
}

/**
 * The plan's overall status, as Slack shows it: still running while any task is unfinished, then
 * failed if any task failed, else complete.
 */
export function aggregateStatus(statuses: TaskStatus[]): TaskStatus {
  if (statuses.some((s) => s !== "complete" && s !== "error")) return "in_progress";
  if (statuses.includes("error")) return "error";
  return "complete";
}
