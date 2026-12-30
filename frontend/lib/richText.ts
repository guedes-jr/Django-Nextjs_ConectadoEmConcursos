// Formatted text of questions and comments. Browser only (uses DOMParser).

/** Text colors. Also in globals.css and backend/apps/questions/rich_text.py. */
export const TEXT_COLORS = [
  { name: "Vermelho", value: "#dc2626" },
  { name: "Laranja", value: "#c2410c" },
  { name: "Verde", value: "#15803d" },
  { name: "Azul", value: "#2563eb" },
  { name: "Roxo", value: "#7c3aed" },
];

const colors = new Set(TEXT_COLORS.map((color) => color.value));
const tagPattern = /<\/?[a-z][^>]*>/i;
const safeImage = /^(https:\/\/[^\s]+|data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+)$/;
const inlineTags = new Set(["DIV", "P", "BR", "STRONG", "B", "EM", "I", "U", "S", "STRIKE", "SUB", "SUP", "FONT"]);
const allTags = new Set([...inlineTags, "H1", "H2", "H3", "UL", "OL", "LI", "BLOCKQUOTE", "PRE", "CODE", "A", "IMG"]);

export const isSafeImage = (src: string) => safeImage.test(src);
export const hasMarkup = (value: string) => tagPattern.test(value);

/** `inline` keeps simple formatting only: no links, images, headings or lists. */
export function sanitizeQuestionHtml(value: string, inline = false) {
  const allowed = inline ? inlineTags : allTags;
  const document = new DOMParser().parseFromString(value, "text/html");
  document.querySelectorAll("script,style").forEach((element) => element.remove());
  const clean = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.COMMENT_NODE) { child.remove(); continue; }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const element = child as HTMLElement;
      const color = (element.getAttribute("color") || "").toLowerCase();
      if (!allowed.has(element.tagName) || (element.tagName === "FONT" && !colors.has(color))) {
        clean(element);
        element.replaceWith(...Array.from(element.childNodes));
        continue;
      }
      const href = element.getAttribute("href") || "";
      const src = element.getAttribute("src") || "";
      for (const attribute of Array.from(element.attributes)) element.removeAttribute(attribute.name);
      if (element.tagName === "FONT") element.setAttribute("color", color);
      if (element.tagName === "A" && /^https?:\/\//i.test(href)) { element.setAttribute("href", href); element.setAttribute("target", "_blank"); element.setAttribute("rel", "noreferrer noopener"); }
      if (element.tagName === "IMG") {
        if (!safeImage.test(src)) { element.remove(); continue; }
        element.setAttribute("src", src);
        element.setAttribute("alt", "Figura da questão");
      }
      clean(element);
    }
  };
  clean(document.body);
  return document.body.innerHTML;
}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Stored value (plain text, [[image:…]] markers or HTML) to editor HTML. */
export function toEditorHtml(value: string) {
  const html = hasMarkup(value) ? value : escapeHtml(value).replace(/\r?\n/g, "<br>");
  return sanitizeQuestionHtml(html.replace(/\[\[image:([^\]]+)\]\]/g, (marker, src) => (safeImage.test(src) ? `<img src="${src.replace(/"/g, "&quot;")}">` : marker)));
}

function visibleText(root: Node) {
  let text = "";
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) { text += child.textContent; continue; }
      const { tagName } = child as HTMLElement;
      if (tagName === "BR") { text += "\n"; continue; }
      const block = /^(DIV|P|LI|H[1-3]|BLOCKQUOTE|PRE)$/.test(tagName);
      if (block && text && !text.endsWith("\n")) text += "\n";
      walk(child);
      if (block && child.nextSibling && !text.endsWith("\n")) text += "\n";
    }
  };
  walk(root);
  return text.replace(/\u00a0/g, " ");
}

/** Editor HTML to the stored value: stays plain text while nothing is formatted. */
export function fromEditorHtml(html: string, inline = false) {
  const clean = sanitizeQuestionHtml(html, inline).replace(/&nbsp;/g, " ");
  const { body } = new DOMParser().parseFromString(clean, "text/html");
  const text = visibleText(body).replace(/\n+$/, "");
  if (!text.trim() && !body.querySelector("img")) return "";
  if (body.querySelector(":not(br,div,p)")) return clean;
  return hasMarkup(text) ? `<div>${escapeHtml(text).replace(/\n/g, "<br>")}</div>` : text;
}

/** What the reader sees, for limits and empty checks. */
export function plainText(value: string) {
  if (!hasMarkup(value)) return value;
  return visibleText(new DOMParser().parseFromString(value, "text/html").body);
}

export const isBlank = (value: string) => !plainText(value).trim() && !/<img\b/i.test(value);
