import type { ContextBlock } from "@slack/types";
import { Text, type TextObject } from "../Text";
import { asString, objectsIn } from "../payloadValues";
import { imageUrl } from "../safeUrl";
import type { BlockProps, Json } from "../types";
import { useImageSource } from "../useImageSource";

export function Context({ block }: BlockProps<ContextBlock>) {
  const source = useImageSource();
  return (
    <div className="sbk-context">
      {objectsIn<ContextBlock["elements"][number]>(block.elements).map((el, i) =>
        el.type === "image" ? (
          <img
            key={i}
            className="sbk-context__image"
            src={imageUrl(source(el as unknown as Json))}
            alt={asString(el.alt_text)}
            // As Slack's, instead of the tooltip an image block has (extra/fidelity/image/small-alt).
            title={asString(el.alt_text)?.trim() ? asString(el.alt_text) : undefined}
          />
        ) : (
          <span key={i} className="sbk-context__text">
            <Text text={el as TextObject} emojiSize={16} />
          </span>
        ),
      )}
    </div>
  );
}
