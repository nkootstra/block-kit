/**
 * The button Slack ends the cut content of an attachment with. It stays the same button when it's
 * pressed, so it keeps the focus.
 */
export function ShowMore({ expanded, onToggle }: { expanded: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="sbk-show-more" aria-expanded={expanded} onClick={onToggle}>
      {expanded ? "Show less" : "Show more"}
    </button>
  );
}
