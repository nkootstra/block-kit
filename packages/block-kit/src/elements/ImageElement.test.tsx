import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BlockKitProvider } from "../context";
import { ImageElement } from "./ImageElement";

afterEach(cleanup);

describe("<ImageElement>", () => {
  it("renders the image_url and alt_text", () => {
    const element = { type: "image", image_url: "https://example.com/a.png", alt_text: "a widget" };
    const { container } = render(<ImageElement element={element as never} blockId="b1" />);
    const img = container.querySelector("img.sbk-image-element") as HTMLImageElement;
    expect(img.src).toBe("https://example.com/a.png");
    expect(img.alt).toBe("a widget");
  });

  it.each([null, undefined])("shows its Slack file when image_url is %s", (image_url) => {
    const element = { type: "image", image_url, slack_file: { id: "F0000001" }, alt_text: "file" };
    render(
      <BlockKitProvider
        resolvers={{ slackFile: (file) => ({ url: `https://example.com/${file.id}.png` }) }}
      >
        <ImageElement element={element as never} blockId="b1" />
      </BlockKitProvider>,
    );
    expect(screen.getByAltText<HTMLImageElement>("file").src).toBe(
      "https://example.com/F0000001.png",
    );
  });

  it("has an undefined src when image_url is absent", () => {
    const element = { type: "image", alt_text: "no url" };
    const { container } = render(<ImageElement element={element as never} blockId="b1" />);
    const img = container.querySelector("img.sbk-image-element") as HTMLImageElement;
    expect(img.getAttribute("src")).toBeNull();
  });
});
