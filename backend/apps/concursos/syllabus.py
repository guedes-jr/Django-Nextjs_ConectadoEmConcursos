"""Separa o conteúdo programático colado do edital em disciplinas e assuntos."""
import re

from apps.questions.naming import normalize_discipline

# No meio da linha, o número só abre um item se vier depois de pontuação e antes de
# maiúscula: "art. 92 a 126" e "Lei nº 8.112" não são numeração.
NUMBERED = re.compile(r"(?:^\d{1,2}(?:\.\d{1,2})*[.)]?\s*[-–]?\s+(?=\S)|(?<=[.;:)])\s+\d{1,2}(?:\.\d{1,2})*[.)]?\s*[-–]?\s+(?=[A-ZÀ-Ý\"“(]))")
STARTS_NUMBERED = re.compile(r"^\d{1,2}(?:\.\d{1,2})*[.)]?\s*[-–]?\s+\S")
BULLET = re.compile(r"^[•▪●○*\-–—]\s*")
MAX_ITEMS = 1000


def _is_upper(text):
    letters = [char for char in text if char.isalpha()]
    return len(letters) >= 3 and sum(char.isupper() for char in letters) / len(letters) >= 0.8


def _heading(line, following):
    """`(disciplina, restante da linha)` quando a linha abre uma disciplina."""
    if STARTS_NUMBERED.match(line) or BULLET.match(line):
        return None
    before, colon, after = line.partition(":")
    if colon and len(before) <= 100 and (_is_upper(before) or not after.strip() or STARTS_NUMBERED.match(after.strip())
                                          or (len(before) <= 60 and ";" in after)):
        return before, after
    if len(line) <= 100 and _is_upper(line):
        return line, ""
    if len(line) <= 80 and line[-1] not in ".;," and STARTS_NUMBERED.match(following):
        return line, ""
    return None


def _split(content):
    marks = list(NUMBERED.finditer(content))
    if marks:
        pieces = [content[:marks[0].start()]]
        pieces += [content[mark.end():(marks[i + 1].start() if i + 1 < len(marks) else len(content))] for i, mark in enumerate(marks)]
    else:
        pieces = content.split(";")
    for piece in pieces:
        name = " ".join(BULLET.sub("", piece.strip()).split()).strip(" .;:")
        if name:
            yield name[:300].strip()


def parse_syllabus(text):
    lines = [" ".join(line.split()) for line in str(text or "").splitlines()]
    lines = [line for line in lines if line]
    items, seen, discipline = [], set(), ""
    for index, line in enumerate(lines):
        heading = _heading(line, lines[index + 1] if index + 1 < len(lines) else "")
        content = line
        if heading:
            name = heading[0].strip(" .-–")
            discipline = normalize_discipline(name.lower() if _is_upper(name) else name)[:100]
            content = heading[1].strip()
        for name in _split(content) if content else ():
            if (discipline, name.casefold()) not in seen and len(items) < MAX_ITEMS:
                seen.add((discipline, name.casefold()))
                items.append({"discipline": discipline, "name": name})
    return items
