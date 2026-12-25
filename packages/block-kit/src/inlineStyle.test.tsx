import { act } from "@testing-library/react";
import type { CSSProperties } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { inlineStyle } from "./inlineStyle";
import { Message } from "./Message";

afterEach(() => vi.restoreAllMocks());

/** Hydrates a server's HTML in which the browser ignored each `style`, as a strict policy makes it. */
async function hydrated(element: React.ReactNode) {
  const host = document.createElement("div");
  host.innerHTML = renderToString(element);
  // jsdom has no policy: the attributes stay as they are, and what they set is emptied.
  for (const el of host.querySelectorAll<HTMLElement>("[style]")) {
    const attribute = el.getAttribute("style")!;
    el.style.cssText = "";
    const read = el.getAttribute.bind(el);
    el.getAttribute = (name) => (name === "style" ? attribute : read(name));
  }
  const reported = vi.spyOn(console, "error").mockImplementation(() => {});
  const root = await act(async () =>
    hydrateRoot(host, element, { onRecoverableError: (error) => console.error(error) }),
  );
  return { host, root, reported };
}

describe("a style the browser ignored in a server's HTML", () => {
  it("is set once React has hydrated, without a warning", async () => {
    const style = {
      width: 22,
      marginTop: -11,
      top: 0,
      textAlign: "right",
      maxHeight: undefined,
      "--offset": 2,
    } as CSSProperties;
    const { host, root, reported } = await hydrated(<p {...inlineStyle(style)}>Text</p>);
    expect(host.querySelector("p")!.style.cssText).toBe(
      "width: 22px; margin-top: -11px; top: 0px; text-align: right; --offset: 2;",
    );
    expect(reported).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  it("follows a later render", async () => {
    const { host, root } = await hydrated(<p {...inlineStyle({ color: "red", width: 10 })} />);
    act(() => root.render(<p {...inlineStyle({ color: "blue" })} />));
    expect(host.querySelector("p")!.style.cssText).toBe("color: blue;");
    act(() => root.unmount());
  });

  it("leaves a style alone that wasn't ignored", async () => {
    const element = <p {...inlineStyle({ width: 22, color: "red" })} />;
    const host = document.createElement("div");
    host.innerHTML = renderToString(element);
    const set = vi.spyOn(CSSStyleDeclaration.prototype, "setProperty");
    const root = await act(async () => hydrateRoot(host, element));
    expect(host.innerHTML).toBe('<p style="width:22px;color:red"></p>');
    expect(set).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  it("brings back an image block's photo, without a warning", async () => {
    const { host, root, reported } = await hydrated(
      <Message
        ts={43_200}
        timeZone="UTC"
        blocks={[{ type: "image", image_url: "https://example.com/a;b.png", alt_text: "A lake" }]}
      />,
    );
    const frame = host.querySelector<HTMLElement>(".sbk-image__frame")!;
    expect(frame.style.backgroundImage).toContain("https://example.com/a;b.png");
    expect(reported).not.toHaveBeenCalled();
    act(() => root.unmount());
  });
});
