/**
 * `node.textContent`, with the emoji it leaves out because they're images: the character as it was
 * typed, or the shortcode. A line break is one too.
 */
export function readText(node: Node): string {
  if (node.nodeType === 3) return node.nodeValue ?? "";
  if (node.nodeType === 1) {
    const element = node as Element;
    if (element.matches("br, .sbk-rich-text__br")) return "\n";
    const typed = element.getAttribute("data-text");
    if (typed !== null) return typed;
    if (element.classList.contains("sbk-emoji")) return element.querySelector("img")?.alt ?? "";
  }
  return Array.from(node.childNodes, readText).join("");
}
