/**
 * `node.textContent`, with the emoji it leaves out because they're images: the character as it was
 * typed, or the shortcode.
 */
export function readText(node: Node): string {
  if (node.nodeType === 3) return node.nodeValue ?? "";
  if (node.nodeType === 1 && (node as Element).classList.contains("sbk-emoji")) {
    const emoji = node as Element;
    return emoji.getAttribute("data-text") ?? emoji.querySelector("img")?.alt ?? "";
  }
  return Array.from(node.childNodes, readText).join("");
}
