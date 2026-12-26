import type { ReactNode } from "react";

interface FontIconProps {
  /** Places the icon and sets its size, as the size of its text. */
  className: string;
  /** The character's font, in IconFonts.css. */
  icon: "clock" | "envelope" | "link" | "search";
  /** The svg for a page without the font. */
  children: ReactNode;
}

/** An icon that is a character of our own font, as Slack's is one of its icon font (FontIcon.css). */
export function FontIcon({ className, icon, children }: FontIconProps) {
  return (
    <span className={className} aria-hidden="true">
      <span className={`sbk-font-icon sbk-font-icon--${icon}`}>{children}</span>
    </span>
  );
}
