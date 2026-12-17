import { describe, expect, it } from "bun:test";
import { FontPools } from "./fontFaces";

const CDN = "https://a.slack-edge.com/bv1-13-br/";
const lato = (file: string, weight = 400, style = "normal") =>
  `@font-face { font-family: Slack-Lato; font-weight: ${weight}; font-style: ${style}; src: url("${CDN}${file}") format("woff2"); }`;
const mono = `@font-face { font-family: Slack-Roboto-Mono; font-weight: 100 700; font-style: normal; src: url("${CDN}RobotoMono-Regular.woff2") format("woff2"); }`;
const snapshot = (...faces: string[]) => `<style>${faces.join("\n")}</style><div>text</div>`;

const old = snapshot(lato("lato-regular-ef8e44a.woff2"), mono);
const current = snapshot(lato("lato-3-lato-regular-e68cf62.woff2"));

describe("FontPools", () => {
  it("gives each reference the Lato files of its own generation", () => {
    const pools = new FontPools();
    pools.add(old);
    pools.add(current);
    expect(pools.facesFor(old)).toContain("lato-regular-ef8e44a");
    expect(pools.facesFor(old)).not.toContain("lato-3-");
    expect(pools.facesFor(current)).toContain("lato-3-lato-regular-e68cf62");
    expect(pools.facesFor(current)).not.toContain("lato-regular-ef8e44a");
  });

  it("does not depend on which generation was added first", () => {
    const pools = new FontPools();
    pools.add(current);
    pools.add(old);
    expect(pools.facesFor(old)).toContain("lato-regular-ef8e44a");
  });

  it("gives a face a snapshot lacks from another snapshot of the same generation", () => {
    const pools = new FontPools();
    pools.add(snapshot(lato("lato-3-lato-regular-e68cf62.woff2")));
    pools.add(snapshot(lato("lato-3-lato-black-9aeae44.woff2", 900)));
    const faces = pools.facesFor(snapshot(lato("lato-3-lato-regular-e68cf62.woff2")));
    expect(faces).toContain("lato-3-lato-black-9aeae44");
  });

  it("keeps the other families in every generation's set", () => {
    const pools = new FontPools();
    pools.add(old);
    pools.add(current);
    expect(pools.facesFor(current)).toContain("RobotoMono-Regular");
  });

  it("gives a reference with no Lato the newest generation", () => {
    const pools = new FontPools();
    pools.add(old);
    pools.add(current);
    expect(pools.facesFor("<div>no fonts</div>")).toContain("lato-3-lato-regular-e68cf62");
  });

  describe("a reference that recorded no Lato but says when it was captured", () => {
    const at = (capturedAt: string, body: string) =>
      `<script type="application/json" id="sbk-reference-meta">{"capturedAt":"${capturedAt}"}</script>${body}`;
    const oldDay = at("2026-12-13T11:45:23.472Z", old);
    const newDay = at("2026-12-16T17:16:34.411Z", current);

    it("keeps the generation it was captured in while a recapture is half done", () => {
      const pools = new FontPools();
      pools.add(oldDay);
      pools.add(newDay);
      const faces = pools.facesFor(at("2026-12-13T13:00:00.000Z", "<div>no fonts</div>"));
      expect(faces).toContain("lato-regular-ef8e44a");
      expect(faces).not.toContain("lato-3-");
    });

    it("gets the new generation once it was captured after the move to Lato 3", () => {
      const pools = new FontPools();
      pools.add(oldDay);
      pools.add(newDay);
      const faces = pools.facesFor(at("2026-12-17T01:00:00.000Z", "<div>no fonts</div>"));
      expect(faces).toContain("lato-3-lato-regular-e68cf62");
    });

    it("gets the newest generation when nothing captured before it recorded Lato", () => {
      const pools = new FontPools();
      pools.add(oldDay);
      pools.add(newDay);
      const faces = pools.facesFor(at("2026-12-01T00:00:00.000Z", "<div>no fonts</div>"));
      expect(faces).toContain("lato-3-lato-regular-e68cf62");
    });

    it("gives ours the generation's files too, so both sides measure the same font", () => {
      const pools = new FontPools();
      pools.add(oldDay);
      pools.add(newDay);
      const none = at("2026-12-13T13:00:00.000Z", "<div>no fonts</div>");
      expect(pools.ourFacesFor(none)).toContain("lato-regular-ef8e44a");
    });
  });

  it("makes a bold italic recorded as weight 400 weight 700", () => {
    const pools = new FontPools();
    const bold = snapshot(lato("lato-3-lato-italic-bold-91b4e8b.woff2", 400, "italic"));
    pools.add(bold);
    expect(pools.facesFor(bold)).toContain("font-weight: 700; font-style: italic");
  });
});

describe("FontPools.ourFacesFor", () => {
  const pools = new FontPools();
  pools.add(old);
  pools.add(snapshot(lato("lato-3-lato-regular-e68cf62.woff2"), mono));

  it("leaves Slack's Lato 3 out, so the package's own font is what gets measured", () => {
    const faces = pools.ourFacesFor(current);
    expect(faces).not.toContain("Slack-Lato");
    expect(faces).toContain("RobotoMono-Regular");
  });

  it("still gives a reference of an earlier generation the files it was drawn with", () => {
    expect(pools.ourFacesFor(old)).toContain("lato-regular-ef8e44a");
  });
});
