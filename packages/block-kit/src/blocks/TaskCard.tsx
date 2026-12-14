import { useId, useState } from "react";
import { Collapse } from "../data/Collapse";
import { CaretIcon } from "../data/icons";
import { RichTextMini } from "../data/richTextMini";
import { DotIcon, isRunning, StatusIcon, StatusText, type TaskStatus } from "../data/statusIcon";
import { asString, objectsIn } from "../payloadValues";
import type { BlockProps, Json } from "../types";
import { Link } from "../Link";

interface TaskCardSource extends Json {
  type: "url";
  url: string;
  text?: string;
}

interface TaskCardBlock extends Json {
  type: "task_card";
  task_id: string;
  title: string;
  status: TaskStatus;
  details?: Json;
  output?: Json;
  sources?: TaskCardSource[];
}

export function TaskCard({ block }: BlockProps<TaskCardBlock>) {
  const [expanded, setExpanded] = useState(false);
  const statusId = useId();
  const sources = objectsIn<TaskCardSource>(block.sources);
  // Slack disables the toggle, and drops its caret, when the card has nothing to reveal.
  const expandable = Boolean(block.details || block.output || sources.length > 0);
  const pillContent = (
    <span className="sbk-task-card__pill-content">
      <span className="sbk-task-card__pill-icon">
        <StatusIcon status={block.status} />
      </span>
      <span
        className={`sbk-task-card__pill-title${isRunning(block.status) ? " sbk-task-card__pill-title--running" : ""}`}
      >
        {asString(block.title)}
      </span>
      <StatusText status={block.status} id={statusId} />
      {expandable ? (
        <span className="sbk-task-card__pill-chevron">
          <CaretIcon direction={expanded ? "down" : "right"} />
        </span>
      ) : null}
    </span>
  );

  return (
    <div className="sbk-task-card">
      {/* Slack draws a card with nothing to reveal as a disabled toggle that still takes focus, and
          marks the others aria-disabled="false". */}
      <button
        type="button"
        className="sbk-task-card__pill"
        aria-expanded={expanded}
        aria-disabled={!expandable}
        // Slack's name for the pill; the status, which the pill shows only as an icon, describes it.
        aria-label={`Tasks performed: ${asString(block.title) ?? ""}`}
        aria-describedby={statusId}
        onClick={expandable ? () => setExpanded((value) => !value) : undefined}
      >
        {pillContent}
      </button>
      <Collapse open={expanded}>
        <div className="sbk-task-card__body">
          {block.details ? (
            <div className="sbk-task-card__details">
              <RichTextMini value={block.details} />
            </div>
          ) : null}
          {block.output || sources.length > 0 ? (
            <div className="sbk-task-card__step">
              <div className="sbk-task-card__rail">
                <span className="sbk-task-card__dot">
                  <DotIcon status="pending" />
                </span>
                <span className="sbk-task-card__line" />
              </div>
              <div className="sbk-task-card__step-content">
                {block.output ? (
                  <div className="sbk-task-card__output">
                    <RichTextMini value={block.output} />
                  </div>
                ) : null}
                {sources.length > 0 ? (
                  <ul className="sbk-task-card__sources">
                    {sources.map((source, i) => (
                      <li key={asString(source.url) ?? i}>
                        <Link
                          className="sbk-task-card__source-link"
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
            </div>
          ) : null}
        </div>
      </Collapse>
    </div>
  );
}
