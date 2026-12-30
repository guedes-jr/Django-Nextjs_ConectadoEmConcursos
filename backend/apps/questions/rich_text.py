"""Texto formatado de questões e comentários: leitura sem marcação e limpeza."""

import re
from html import escape, unescape
from html.parser import HTMLParser

TAG_RE = re.compile(r"</?[a-z][^>]*>", re.IGNORECASE)
_HIDDEN = {"script", "style"}
_BLOCKS = {"div", "p", "li", "ul", "ol", "blockquote", "pre", "h1", "h2", "h3"}
_INLINE = {"b", "strong", "i", "em", "u", "s", "strike", "sub", "sup", "div", "p"}
# Mesma paleta de `frontend/lib/richText.ts`.
TEXT_COLORS = {"#dc2626", "#c2410c", "#15803d", "#2563eb", "#7c3aed"}


class _PlainText(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts, self.hidden = [], 0

    def handle_starttag(self, tag, attrs):
        if tag in _HIDDEN:
            self.hidden += 1
        elif tag == "br" or tag in _BLOCKS:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in _HIDDEN:
            self.hidden = max(0, self.hidden - 1)
        elif tag in _BLOCKS:
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


class _InlineCleaner(HTMLParser):
    allowed = _INLINE

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts, self.open, self.hidden = [], [], 0

    def handle_starttag(self, tag, attrs):
        if tag in _HIDDEN:
            self.hidden += 1
        elif tag == "br":
            self.parts.append("<br>")
        elif tag in self.allowed:
            self.parts.append(f"<{tag}>")
            self.open.append(tag)
        elif tag == "font":
            color = (dict(attrs).get("color") or "").lower()
            if color in TEXT_COLORS:
                self.parts.append(f'<font color="{color}">')
                self.open.append(tag)

    def handle_endtag(self, tag):
        if tag in _HIDDEN:
            self.hidden = max(0, self.hidden - 1)
        elif tag in self.open:
            while True:
                current = self.open.pop()
                self.parts.append(f"</{current}>")
                if current == tag:
                    break

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(escape(data, quote=False))


def plain_text(value) -> str:
    """Só o texto visível. Conteúdo sem marcação volta intacto."""
    text = str(value or "")
    if not TAG_RE.search(text):
        return text
    parser = _PlainText()
    parser.feed(text)
    parser.close()
    lines = "".join(parser.parts).replace("\xa0", " ").split("\n")
    return "\n".join(line.strip() for line in lines if line.strip())


def clean_inline(value) -> str:
    """Mantém somente formatação simples (sem links, imagens ou atributos)."""
    text = str(value or "")
    if not TAG_RE.search(text):
        return text
    parser = _InlineCleaner()
    parser.feed(text)
    parser.close()
    cleaned = "".join(parser.parts) + "".join(f"</{tag}>" for tag in reversed(parser.open))
    if TAG_RE.search(cleaned):
        return cleaned
    plain = unescape(cleaned)
    # Texto que apenas se parece com marcação continua escapado.
    return f"<div>{cleaned}</div>" if TAG_RE.search(plain) else plain


class _PublicCleaner(_InlineCleaner):
    allowed = _INLINE | {"ul", "ol", "li", "blockquote", "pre"}


def public_html(value) -> str:
    """HTML seguro para página aberta: só formatação, sem links, imagens ou atributos."""
    text = str(value or "").strip()
    if not TAG_RE.search(text):
        return escape(text, quote=False).replace("\r\n", "\n").replace("\n", "<br>")
    parser = _PublicCleaner()
    parser.feed(text)
    parser.close()
    return "".join(parser.parts) + "".join(f"</{tag}>" for tag in reversed(parser.open))
