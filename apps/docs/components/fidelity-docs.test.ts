import { describe, expect, it } from "bun:test";
import { docsPath } from "./fidelity-docs";

describe("docsPath", () => {
  it("links a block to its page", () => {
    expect(docsPath("data_visualization", "block")).toBe("/blocks/data-visualization");
  });

  it("links elements documented together to their shared page", () => {
    expect(docsPath("multi_users_select", "element")).toBe("/elements/select-menus");
    expect(docsPath("email_text_input", "element")).toBe("/elements/text-inputs");
    expect(docsPath("datepicker", "element")).toBe("/elements/date-picker");
  });

  it("links other elements to their own page", () => {
    expect(docsPath("radio_buttons", "element")).toBe("/elements/radio-buttons");
    expect(docsPath("image_element", "element")).toBe("/elements/image-element");
  });

  it("links rich text elements and task card sources to their block", () => {
    expect(docsPath("rich_text.user", "rich-text")).toBe("/blocks/rich-text");
    expect(docsPath("url_source", "element")).toBe("/blocks/task-card");
  });
});
