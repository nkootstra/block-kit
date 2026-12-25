import { useState, version } from "react";
import type { CSSProperties, HTMLAttributes } from "react";
import { CaretIcon } from "../data/icons";
import { asString, objectsIn } from "../payloadValues";
import type { BlockProps, Json } from "../types";
import { Card } from "./Card";
import { inlineStyle } from "../inlineStyle";

/**
 * `inert` as the installed React takes it: a boolean from 19, which treats an empty string as off,
 * and the empty string before it, which warns about a boolean on an attribute it doesn't know.
 */
const INERT = (Number.parseInt(version, 10) >= 19 ? true : "") as unknown as undefined;

/**
 * Slack's carousel: one card at a time, with a Previous and a Next slide button either side of it.
 * Every card sits in the same grid cell; the one on show is at rest and the rest are moved aside by
 * `transform`, hidden and `inert`, so only the visible card takes focus.
 */
export function Carousel({ block }: BlockProps) {
  const elements = objectsIn<Json>((block as Json).elements);
  const [shown, setShown] = useState(0);
  const last = elements.length - 1;
  // Never past the cards a changed payload left behind.
  const current = Math.min(shown, Math.max(last, 0));

  const go = (to: number) => setShown(Math.min(Math.max(to, 0), Math.max(last, 0)));

  // An arrow at either end stays enabled and in the tab order, as Slack's does (`aria-disabled`).
  const arrow = (side: "previous" | "next") => {
    const atEnd = side === "previous" ? current <= 0 : current >= last;
    return (
      <button
        type="button"
        className="sbk-icon-button sbk-carousel__arrow"
        aria-label={side === "previous" ? "Previous slide" : "Next slide"}
        aria-disabled={atEnd ? true : undefined}
        onClick={() => go(current + (side === "previous" ? -1 : 1))}
      >
        <CaretIcon direction={side === "previous" ? "left" : "right"} size={20} />
      </button>
    );
  };

  return (
    <div className="sbk-carousel" role="group" aria-roledescription="carousel">
      <div className="sbk-carousel__row">
        {arrow("previous")}
        <div className="sbk-carousel__viewport">
          <div className="sbk-carousel__track">
            {elements.map((card, i) => {
              const offset = i - current;
              return (
                <div
                  className="sbk-carousel__item"
                  key={asString(card.block_id) ?? i}
                  role="group"
                  aria-roledescription="slide"
                  aria-label={`${i + 1} of ${elements.length}`}
                  data-offset={offset === 0 ? undefined : offset}
                  {...(offset !== 0 ? ({ inert: INERT } as HTMLAttributes<HTMLDivElement>) : {})}
                  {...inlineStyle({ "--sbk-slide-offset": offset } as CSSProperties)}
                >
                  <Card
                    block={card}
                    blockId={(card.block_id as string) ?? `carousel-card-${i}`}
                    index={i}
                  />
                </div>
              );
            })}
          </div>
        </div>
        {arrow("next")}
      </div>
    </div>
  );
}
