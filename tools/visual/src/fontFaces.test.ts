import { describe, expect, it } from "bun:test";
import { FontPools, otherLato } from "./fontFaces";

const CDN = "https://a.slack-edge.com/bv1-13-br/";
const lato = (file: string, weight = 400, style = "normal") =>
  `@font-face { font-family: Slack-Lato; font-weight: ${weight}; font-style: ${style}; src: url("${CDN}${file}") format("woff2"); }`;
const mono = `@font-face { font-family: Slack-Roboto-Mono; font-weight: 100 700; font-style: normal; src: url("${CDN}RobotoMono-Regular.woff2") format("woff2"); }`;
const snapshot = (...faces: string[]) => `<style>${faces.join("\n")}</style><div>text</div>`;

const regular = snapshot(lato("lato-3-lato-regular-e68cf62.woff2"), mono);

describe("FontPools", () => {
  it("gives every reference the faces any snapshot recorded", () => {
    const pools = new FontPools();
    pools.add("a", regular);
    pools.add("b", snapshot(lato("lato-3-lato-black-9aeae44.woff2", 900)));
    expect(pools.faces()).toContain("lato-3-lato-regular-e68cf62");
    expect(pools.faces()).toContain("lato-3-lato-black-9aeae44");
    expect(pools.faces()).toContain("RobotoMono-Regular");
  });

  it("keeps one file per family, weight and style", () => {
    const pools = new FontPools();
    pools.add("a", regular);
    pools.add("b", snapshot(lato("lato-3-lato-regular-0d1e2f3.woff2")));
    expect(pools.faces()).toContain("lato-3-lato-regular-e68cf62");
    expect(pools.faces()).not.toContain("lato-3-lato-regular-0d1e2f3");
  });

  it("makes a bold italic recorded as weight 400 weight 700", () => {
    const pools = new FontPools();
    pools.add("a", snapshot(lato("lato-3-lato-italic-bold-91b4e8b.woff2", 400, "italic")));
    expect(pools.faces()).toContain("font-weight: 700; font-style: italic");
  });

  it("leaves Slack's Lato out of ours, so the package's own font is what gets measured", () => {
    const pools = new FontPools();
    pools.add("a", regular);
    expect(pools.ourFaces()).not.toContain("Slack-Lato");
    expect(pools.ourFaces()).toContain("RobotoMono-Regular");
  });

  it("refuses a reference drawn with the Lato before Lato 3, naming it and the file", () => {
    const pools = new FontPools();
    expect(() => pools.add("demo/old", snapshot(lato("lato-regular-ef8e44a.woff2")))).toThrow(
      "  demo/old: lato-regular-ef8e44a.woff2\n",
    );
  });

  it("refuses a reference drawn with a Lato after Lato 3", () => {
    const pools = new FontPools();
    expect(() =>
      pools.add("demo/next", snapshot(lato("lato-4-lato-regular-1a2b3c4.woff2"))),
    ).toThrow("  demo/next: lato-4-lato-regular-1a2b3c4.woff2\n");
  });
});

describe("otherLato", () => {
  it("names each Slack-Lato file a snapshot records that isn't Lato 3", () => {
    const mixed = snapshot(
      lato("lato-3-lato-regular-e68cf62.woff2"),
      lato("lato-black-5d1b2a0.woff2", 900),
      mono,
    );
    expect(otherLato(mixed)).toEqual(["lato-black-5d1b2a0.woff2"]);
  });

  it("names a file by its own name, not by a lato-3- folder it's served from", () => {
    const html = snapshot(
      `@font-face { font-family: Slack-Lato; font-weight: 400; font-style: normal; src: url("${CDN}lato-3-assets/lato-regular-ef8e44a.woff2") format("woff2"); }`,
    );
    expect(otherLato(html)).toEqual(["lato-regular-ef8e44a.woff2"]);
  });

  it("names a file recorded in two faces once", () => {
    const twice = snapshot(lato("lato-regular-ef8e44a.woff2"), lato("lato-regular-ef8e44a.woff2"));
    expect(otherLato(twice)).toEqual(["lato-regular-ef8e44a.woff2"]);
  });

  it("names none for a snapshot on Lato 3 or with no Lato", () => {
    expect(otherLato(regular)).toEqual([]);
    expect(otherLato("<div>no fonts</div>")).toEqual([]);
  });
});
