import { ClockIcon } from "../icons";

/** The clock in a time field: a character of our own font, or an svg on a page without it (FontIcon.css). */
export function FieldClock({ className }: { className: string }) {
  return (
    <span className={className} aria-hidden="true">
      <span className="sbk-font-icon sbk-clock">
        <ClockIcon />
      </span>
    </span>
  );
}
