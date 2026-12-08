import { createElement } from "react";
import { safeJournalLink } from "./journal-model";

const elementTypes = {
  paragraph: "p", blockquote: "blockquote", bulletList: "ul", orderedList: "ol", listItem: "li",
};
const marks = { bold: "strong", italic: "em", underline: "u", strike: "s" };
const alignments = ["left", "center", "right", "justify"];

function renderNode(node, key) {
  if (node.type === "text") {
    let value = node.text;
    for (const mark of node.marks ?? []) {
      if (mark.type === "link") {
        const href = safeJournalLink(mark.attrs?.href);
        if (href) value = <a href={href} target="_blank" rel="noopener noreferrer">{value}</a>;
      } else if (Object.hasOwn(marks, mark.type)) {
        value = createElement(marks[mark.type], null, value);
      }
    }
    return createElement("span", { key }, value);
  }
  if (node.type === "hardBreak") return <br key={key} />;
  const tag = node.type === "heading" ? `h${node.attrs.level}` : elementTypes[node.type];
  if (!tag) return null;
  const textAlign = alignments.includes(node.attrs?.textAlign) ? node.attrs.textAlign : undefined;
  return createElement(tag, {
    key,
    style: textAlign ? { textAlign } : undefined,
    start: node.type === "orderedList" ? node.attrs?.start : undefined,
  }, node.content?.length ? node.content.map(renderNode) : (tag === "p" ? <br /> : null));
}

export default function JournalContent({ document }) {
  return <div className="journal-prose">{document.content.map(renderNode)}</div>;
}
