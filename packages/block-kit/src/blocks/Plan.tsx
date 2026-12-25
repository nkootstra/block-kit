import { useId, useState } from "react";
import { Collapse } from "../data/Collapse";
import { CaretIcon } from "../data/icons";
import {
  aggregateStatus,
  isRunning,
  StatusIcon,
  StatusText,
  type TaskStatus,
  TimelineIcon,
} from "../data/statusIcon";
import { asObject, asString, objectsIn } from "../payloadValues";
import type { BlockProps, Json } from "../types";
import { Link } from "../Link";
import { TaskRichText } from "./RichText";

interface PlanSource extends Json {
  type: "url";
  url: string;
  text?: string;
}

interface PlanTask extends Json {
  task_id: string;
  title: string;
  status: TaskStatus;
  details?: Json;
  output?: Json;
  sources?: PlanSource[];
}

interface PlanBlock extends Json {
  type: "plan";
  title: string;
  tasks: PlanTask[];
}

/**
 * One step of the plan. As in Slack, a thin line joins each step's icon to the next, its details
 * start open, and the title is a button that hides and shows them instantly. A task with nothing
 * to reveal gets the same header as plain text, with no caret: Slack's is a disabled button marked as
 * expanded (extra/fidelity/plan/mixed@tasks), which reads as if something had opened, and here, where
 * every task takes the focus, would be a second stop for the keyboard. The status, shown as an icon, is
 * also in the header as text for screen readers.
 */
function TaskRow({ task }: { task: PlanTask }) {
  const [open, setOpen] = useState(true);
  const statusId = useId();
  const titleId = useId();
  const sources = objectsIn<PlanSource>(task.sources);
  const title = asString(task.title);
  const details = asObject<Json>(task.details);
  const output = asObject<Json>(task.output);
  const expandable = Boolean(details || output || sources.length > 0);
  const bodyId = useId();
  const part = (name: string, shown: unknown) => (shown ? `${bodyId}-${name}` : undefined);

  return (
    // Slack makes each task a focusable list item, so the keyboard can step through a long plan.
    // It's named by its title, as Slack's is, and described by its status and what it holds.
    <li
      className="sbk-plan__task"
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- deliberate, matching Slack
      tabIndex={0}
      aria-label={title}
      aria-describedby={[
        statusId,
        part("details", open && details),
        part("output", open && output),
        part("sources", open && sources.length > 0),
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <span className="sbk-plan__step" aria-hidden="true">
        <span className="sbk-plan__line sbk-plan__line--top" />
        <span className="sbk-plan__task-icon">
          <TimelineIcon status={task.status} />
        </span>
        <span className="sbk-plan__line sbk-plan__line--bottom" />
      </span>
      <div className="sbk-plan__task-content">
        {expandable ? (
          <button
            type="button"
            className="sbk-plan__task-header"
            aria-expanded={open}
            aria-disabled={false}
            // Named by its title, as Slack's is; the status, shown only as an icon, describes it.
            aria-labelledby={titleId}
            aria-describedby={statusId}
            onClick={() => setOpen((value) => !value)}
          >
            <span className="sbk-plan__task-title" id={titleId}>
              {title}
            </span>
            <StatusText status={task.status} id={statusId} />
            <span className="sbk-plan__task-caret">
              <CaretIcon direction={open ? "down" : "right"} />
            </span>
          </button>
        ) : (
          <div className="sbk-plan__task-header">
            <span className="sbk-plan__task-title">{title}</span>
            <StatusText status={task.status} id={statusId} />
          </div>
        )}
        {open && expandable ? (
          <div className="sbk-plan__task-body">
            {details ? (
              <div className="sbk-plan__task-details" id={part("details", true)}>
                <TaskRichText value={details} />
              </div>
            ) : null}
            {output ? (
              <div className="sbk-plan__task-output" id={part("output", true)}>
                <TaskRichText value={output} />
              </div>
            ) : null}
            {sources.length > 0 ? (
              <ul className="sbk-plan__task-sources" id={part("sources", true)}>
                {sources.map((source, i) => (
                  <li key={asString(source.url) ?? i}>
                    <Link
                      className="sbk-plan__task-source-link"
                      href={asString(source.url)}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      {asString(source.text) ?? asString(source.url)}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

export function Plan({ block }: BlockProps<PlanBlock>) {
  const [expanded, setExpanded] = useState(false);
  const statusId = useId();
  const titleId = useId();
  const tasks = objectsIn<PlanTask>(block.tasks);
  const status = aggregateStatus(tasks.map((t) => t.status));

  return (
    // Slack groups the plan under the name "Plan".
    <div className="sbk-plan" role="group" aria-label="Plan">
      <button
        type="button"
        className="sbk-plan__pill"
        aria-expanded={expanded}
        // Slack marks the plan's pill and its task headers aria-disabled="false".
        aria-disabled={false}
        // Named by its title, as Slack's is; the status, shown only as an icon, describes it.
        aria-labelledby={titleId}
        aria-describedby={statusId}
        onClick={() => setExpanded((value) => !value)}
      >
        <span className="sbk-plan__pill-content">
          <span className="sbk-plan__pill-icon">
            <StatusIcon status={status} />
          </span>
          <span
            className={`sbk-plan__pill-title${isRunning(status) ? " sbk-plan__pill-title--running" : ""}`}
            id={titleId}
          >
            {asString(block.title)}
          </span>
          <StatusText status={status} id={statusId} />
          <span className="sbk-plan__pill-chevron">
            <CaretIcon direction={expanded ? "down" : "right"} />
          </span>
        </span>
      </button>
      <Collapse open={expanded}>
        <ul className="sbk-plan__tasks">
          {tasks.map((task) => (
            <TaskRow key={asString(task.task_id)} task={task} />
          ))}
        </ul>
      </Collapse>
    </div>
  );
}
