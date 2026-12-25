#!/usr/bin/env python3
"""Check a feature tour page for what is easy to miss by looking at it.

Usage: check_tour.py page.html [more.html ...]

Errors (exit code 1) break the page or a rule of the skill. Warnings need a look.
Reads the files only, sends nothing. Uses `node --check` when node is there.
"""

import re
import shutil
import subprocess
import sys
import tempfile
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path

SAFE_MAIL = re.compile(r"@(?:[\w-]+\.)*(?:example(?:\.\w+)?|[\w-]+\.(?:test|invalid|example))$", re.I)
SECRETS = {
    "private key": r"-----BEGIN [A-Z ]*PRIVATE KEY",
    "API key": r"\b(?:sk|pk|rk)[-_](?:live|ant|proj)[-_][\w-]{16,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[\w-]{35}\b",
    "GitHub token": r"\bgh[pousr]_\w{30,}|\bgithub_pat_\w{30,}",
    "JWT": r"\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}",
    "database address with a password": r"\b(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql|redis)://[^\s/:@]+:[^\s@]+@",
}
REMOTE = r"(?:https?:)?//"


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tags, self.ids, self.scripts, self.styles = [], [], [], []
        self.raw, self.text = None, []

    def handle_starttag(self, tag, attrs):
        attrs = {name: value or "" for name, value in attrs}
        self.tags.append((tag, attrs, self.getpos()[0]))
        if attrs.get("id"):
            self.ids.append(attrs["id"])
        if tag in ("script", "style"):
            self.raw = (tag, attrs, self.getpos()[0], [])

    def handle_data(self, data):
        (self.raw[3] if self.raw else self.text).append(data)

    def handle_endtag(self, tag):
        if self.raw and tag == self.raw[0]:
            kind, attrs, line, parts = self.raw
            (self.scripts if kind == "script" else self.styles).append(
                (attrs, line, "".join(parts))
            )
            self.raw = None


def script_problem(code, module):
    with tempfile.TemporaryDirectory() as folder:
        file = Path(folder) / ("part.mjs" if module else "part.cjs")
        file.write_text(code, encoding="utf-8")
        run = subprocess.run(
            ["node", "--check", str(file)], capture_output=True, text=True
        )
    if run.returncode == 0:
        return None
    where = re.search(r"part\.[cm]js:(\d+)", run.stderr)
    what = re.search(r"^\w*Error: .*", run.stderr, re.M)
    return int(where[1]) if where else 1, what[0] if what else "does not parse"


def check(path):
    source = path.read_text(encoding="utf-8")
    page = Page()
    page.feed(source)
    page.close()
    errors, warnings = [], []
    css = "\n".join(text for _, _, text in page.styles)
    js = "\n".join(text for _, _, text in page.scripts)
    line_of = lambda at: source.count("\n", 0, at) + 1

    # One file, no network
    for tag, attrs, line in page.tags:
        for name in ("src", "href", "poster", "data", "srcset"):
            value = attrs.get(name, "").strip()
            if not value or (tag in ("a", "area") and name == "href"):
                continue
            if tag in ("use", "image") and value.startswith("#"):
                continue
            if not value.startswith(("data:", "#", "blob:", "javascript:")):
                errors.append(f"line {line}: <{tag}> loads {value[:70]}, put it inline")
    for found in re.finditer(rf"@import|url\(\s*['\"]?{REMOTE}", source):
        errors.append(f"line {line_of(found.start())}: CSS loads a file from outside")
    for found in re.finditer(
        r"\bfetch\(|\bXMLHttpRequest\b|\bnew WebSocket\b|\bsendBeacon\(|\bimport\s*\(", js
    ):
        warnings.append(f"script uses {found[0].strip('(')}: a tour needs no network")

    # The same in HTML that a script writes
    for found in re.finditer(
        rf"<(?:img|script|link|iframe|source|video|audio|image)\b[^>]*?"
        rf"\b(?:src|href)=\\?[\"']?{REMOTE}|\.(?:src|srcset)\s*=\s*[\"'`]{REMOTE}",
        js,
    ):
        errors.append(f"a script loads something from outside: {found[0][-60:]}")

    # Scripts
    if shutil.which("node"):
        for attrs, line, code in page.scripts:
            kind = attrs.get("type", "")
            if kind not in ("", "module", "text/javascript"):
                continue
            problem = script_problem(code, kind == "module")
            if problem:
                errors.append(f"line {line + problem[0] - 1}: {problem[1]}")
    elif page.scripts:
        warnings.append("node is not installed, so the scripts were not parsed")

    # Names that must match. An id can also be made by the script.
    for name, times in Counter(page.ids).items():
        if times > 1:
            errors.append(f'id "{name}" is used {times} times')
    known = set(page.ids) | set(re.findall(r"""\bid=\\?["'`]([\w-]+)""", js))
    known |= set(re.findall(r"""\.id\s*=\s*["'`]([\w-]+)""", js))
    for tag, attrs, line in page.tags:
        targets = [attrs["href"][1:]] if attrs.get("href", "").startswith("#") else []
        for name in ("for", "aria-controls", "aria-labelledby", "aria-describedby"):
            targets += attrs.get(name, "").split()
        for target in targets:
            if target and target not in known:
                errors.append(f'line {line}: <{tag}> points to "{target}", which does not exist')
    # `id="row-${n}"` makes ids that begin with "row-".
    begun = tuple(name for name in known if name.endswith(("-", "_")))
    looks = r"(?:getElementById\(|"
    if re.search(r"\$\s*=[^\n]*getElementById", js):
        looks += r"\$\(|"
    wanted = re.findall(looks + r"(?:querySelector|\$)\(\s*['\"`]#)\s*['\"`]?([\w-]+)['\"`]\s*\)", js)
    wanted += re.findall(r"\bhref=\\?[\"']#([\w-]+)[\"']", js)
    for target in sorted(set(wanted)):
        if target not in known and not target.startswith(begun):
            warnings.append(f'script looks for id "{target}", which is not in the page')

    # Readers
    root = next((attrs for tag, attrs, _ in page.tags if tag == "html"), {})
    if not root.get("lang"):
        errors.append("<html> has no lang")
    if not any(t == "meta" and a.get("name") == "viewport" for t, a, _ in page.tags):
        errors.append("no viewport meta tag: phones show it tiny")
    if not any(t == "title" for t, _, _ in page.tags):
        errors.append("no <title>")
    if not any(t == "meta" and "charset" in a for t, a, _ in page.tags):
        errors.append("no charset: letters with accents can break")
    if sum(t == "h1" for t, _, _ in page.tags) != 1:
        warnings.append("the page should have exactly one <h1>")
    if re.search(r"\banimation\b|\btransition\b|@keyframes", css + js):
        if "prefers-reduced-motion" not in css + js:
            errors.append("it moves, but nothing handles prefers-reduced-motion")
    if re.search(r"outline\s*:\s*(?:none|0)\b", css) and ":focus-visible" not in css:
        errors.append("the focus outline is removed and :focus-visible is not styled")
    for tag, attrs, line in page.tags:
        if tag == "img" and "alt" not in attrs:
            errors.append(f"line {line}: <img> without alt")
        if tag in ("div", "span") and "onclick" in attrs:
            errors.append(f"line {line}: a clickable <{tag}>, use <button>")

    # Words and data
    for found in re.finditer("\u2014|&mdash;|&#8212;|&#x2014;", source, re.I):
        errors.append(f"line {line_of(found.start())}: em dash, use a plain hyphen")
    for found in re.finditer(r"lorem ipsum|\bTODO\b|\bFIXME\b", source, re.I):
        errors.append(f"line {line_of(found.start())}: {found[0]} is still there")
    for name, pattern in SECRETS.items():
        for found in re.finditer(pattern, source):
            errors.append(f"line {line_of(found.start())}: looks like a real {name}")
    mails = set(re.findall(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", source))
    for mail in sorted(mail for mail in mails if not SAFE_MAIL.search(mail)):
        warnings.append(f"{mail}: is that a real address? Use one at example.com")
    size = len(source.encode()) / 1_000_000
    if size > 2:
        warnings.append(f"{size:.1f} MB is a lot for one page")
    return errors, warnings


def main():
    files = [Path(name) for name in sys.argv[1:]]
    if not files:
        sys.exit(__doc__)
    failed = False
    for path in files:
        errors, warnings = check(path)
        failed |= bool(errors)
        print(f"{path}: {len(errors)} errors, {len(warnings)} warnings")
        for text in errors:
            print(f"  ERROR    {text}")
        for text in warnings:
            print(f"  warning  {text}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
