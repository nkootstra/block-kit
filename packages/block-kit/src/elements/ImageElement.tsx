import type { ImageElement as ImageElementType } from "@slack/types";
import { asString } from "../payloadValues";
import { imageUrl } from "../safeUrl";
import type { ElementProps, Json } from "../types";
import { useImageSource } from "../useImageSource";

/** An image element; a `slack_file` one shows through `resolvers.slackFile`, like the image block. */
export function ImageElement({ element }: ElementProps<ImageElementType>) {
  const source = useImageSource();
  return (
    <img
      className="sbk-image-element"
      src={imageUrl(source(element as unknown as Json))}
      alt={asString(element.alt_text)}
    />
  );
}
