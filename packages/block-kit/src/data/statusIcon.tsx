import { own } from "../payloadValues";

/**
 * Status icons shared by the plan/task_card blocks. The sparkle, check, warning and dot are our own
 * drawings, built from simple shapes and tuned by comparing their pixels with Slack's in the
 * reference snapshots; none copies Slack's. The spinner below follows the markup of Slack's.
 */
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

/** A check in a ring, 13px on the toggle bar: our own drawing, sized to cover Slack's pixels. */
export function CheckCircleIcon({ size = 13 }: { size?: number }) {
  return (
    <svg
      className="sbk-status-icon sbk-status-icon--complete"
      viewBox="0 0 20 20"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="8.2" stroke="currentColor" strokeWidth="1.55" />
      <path
        d="M6.75 10.5L8.9 12.35L13.1 7.1"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * A large four-pointed star with two small ones to its right, 12px: what a running plan, step or
 * task card shows, drawn by us to cover the pixels of Slack's sparkle. Its color pulses (see
 * Plan.css), so it sits in a span that carries the animation, as Slack's does.
 */
export function SparkleIcon({ size = 12 }: { size?: number }) {
  return (
    <span
      className="sbk-status-icon sbk-status-icon--sparkle"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 20 20" width={size} height={size} fill="currentColor">
        <path d={`${star(7.5, 9.9, 7.1, 1.1)}${star(16, 4.1, 3, 0.3)}${star(16, 16, 3, 0.3)}`} />
      </svg>
    </span>
  );
}

/** A four-pointed star centered on (x, y), its points `r` out, its sides curving in to `k`. */
function star(x: number, y: number, r: number, k: number) {
  return (
    `M${x} ${y - r}Q${x + k} ${y - k} ${x + r} ${y}Q${x + k} ${y + k} ${x} ${y + r}` +
    `Q${x - k} ${y + k} ${x - r} ${y}Q${x - k} ${y - k} ${x} ${y - r}Z`
  );
}

/**
 * A warning for a failed task: a filled triangle with rounded corners and an exclamation mark cut
 * out of it, 13px. Our own drawing, sized to cover the pixels of Slack's warning.
 */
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
        d="M12.94 4.56L17.95 12.94Q20.89 17.85 15.01 17.85H4.99Q-0.89 17.85 2.05 12.94L7.06 4.56Q10 -0.35 12.94 4.56Z M9.25 6.8H10.75V11.7H9.25Z M9.03 13.7a0.97 0.97 0 1 0 1.94 0a0.97 0.97 0 1 0 -1.94 0Z"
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
      <circle cx="10" cy="10" r="9" />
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
  return (
    <span className="sbk-plan__task-dot">
      <DotIcon status={status} />
    </span>
  );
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
