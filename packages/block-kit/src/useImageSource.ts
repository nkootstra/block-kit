import { useBlockKitConfig } from "./context";
import { asObject, asString } from "./payloadValues";
import type { Json } from "./types";

/**
 * Reads the URL of an image object (an image element, in a context block too, or a card's icon or hero image): its
 * `image_url`, or what `resolvers.slackFile` answers for its `slack_file`. The URL isn't checked
 * yet; that is `imageUrl`'s job, where it's drawn.
 */
export function useImageSource(): (image: Json) => string | undefined {
  const { resolvers } = useBlockKitConfig();
  return (image) => {
    if (image.image_url != null) return asString(image.image_url);
    const file = asObject<{ url?: string; id?: string }>(image.slack_file);
    return file && resolvers.slackFile?.(file)?.url;
  };
}
