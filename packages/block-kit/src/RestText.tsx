import type { ReactNode } from "react";

/**
 * The part of a text behind Show more, and what is `shown` in its place. It's on the page but hidden,
 * so a print and a server's HTML have all of the text.
 */
export function RestText({ shown, children }: { shown?: ReactNode; children: ReactNode }) {
  return (
    <>
      {shown !== undefined && <span className="sbk-rest-shown">{shown}</span>}
      <span className="sbk-rest" hidden>
        {children}
      </span>
    </>
  );
}
