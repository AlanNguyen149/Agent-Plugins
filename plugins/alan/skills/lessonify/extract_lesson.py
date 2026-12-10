#!/usr/bin/env python3
"""Pull the readable lesson text out of a downloaded course page.

Usage:
    python3 extract_lesson.py "path/to/Lesson.html" [--json] [--min-len N]

Course players wrap the actual lesson in a lot of chrome (nav, video controls,
caption settings, cookie banners). This strips that down to the prose worth
summarizing.

If the DOM pass comes back thin, it falls back to scanning inline <script> JSON
blobs — many course platforms ship the full transcript/notes in a bootstrap
variable (window.__chatData, __NEXT_DATA__, etc.) while the DOM only carries the
player shell. When that happens the DOM pass finds nothing but "Volume 100%" and
"Keyboard Shortcuts"; the real content is in the blob.
"""

import argparse
import html as ihtml
import json
import re
import sys
from pathlib import Path

# Player chrome / nav junk that shows up in every lesson on these platforms.
NOISE = re.compile(
    r"(volume\s*\d+%|keyboard shortcuts|captions on/off|fullscreen|"
    r"subtitle settings|font opacity|background opacity|seek forward|"
    r"seek backward|press shift question mark|my profile|sign out|"
    r"copy notes|open in claude|this video is still being processed|"
    r"uh oh! something went wrong|cookie|accept all)",
    re.I,
)

BLOCK_TAGS = r"p|pre|h1|h2|h3|h4|li|blockquote|code|td"


def clean(fragment: str) -> str:
    text = re.sub(r"<[^>]+>", " ", fragment)
    text = ihtml.unescape(text)
    return re.sub(r"[ \t ]+", " ", text).strip()


def from_dom(raw: str) -> list[str]:
    body = re.sub(r"<script.*?</script>", " ", raw, flags=re.S | re.I)
    body = re.sub(r"<style.*?</style>", " ", body, flags=re.S | re.I)
    body = re.sub(r"<(nav|header|footer|svg).*?</\1>", " ", body, flags=re.S | re.I)

    blocks = re.findall(
        rf"<(?:{BLOCK_TAGS})[^>]*>(.*?)</(?:{BLOCK_TAGS})>", body, flags=re.S | re.I
    )
    out, seen = [], set()
    for block in blocks:
        text = clean(block)
        if not text or text in seen or NOISE.search(text):
            continue
        seen.add(text)
        out.append(text)
    return out


def walk_json(node, found: list[str]) -> None:
    """Collect long string leaves from a decoded JSON blob."""
    if isinstance(node, str):
        if len(node) > 120:
            found.append(node)
    elif isinstance(node, dict):
        for value in node.values():
            walk_json(value, found)
    elif isinstance(node, list):
        for value in node:
            walk_json(value, found)


def from_script_blobs(raw: str) -> list[str]:
    """Find lesson text stashed in inline JSON bootstrap variables."""
    found: list[str] = []
    for blob in re.findall(
        r"(?:window\.\w+|__NEXT_DATA__|self\.__\w+)\s*=\s*(\{.*?\}|\[.*?\])\s*[;<]",
        raw,
        flags=re.S,
    ):
        try:
            walk_json(json.loads(blob), found)
        except (json.JSONDecodeError, RecursionError):
            continue

    out, seen = [], set()
    for chunk in found:
        # Blobs often hold markdown/HTML notes; flatten to readable lines.
        for line in clean(chunk).split("\n"):
            line = line.strip()
            if len(line) > 40 and line not in seen and not NOISE.search(line):
                seen.add(line)
                out.append(line)
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("path")
    ap.add_argument("--json", action="store_true", help="emit a JSON array")
    ap.add_argument(
        "--min-len",
        type=int,
        default=1,
        help="drop blocks shorter than this many characters",
    )
    args = ap.parse_args()

    source = Path(args.path)
    if not source.exists():
        print(f"not found: {source}", file=sys.stderr)
        return 1

    raw = source.read_text(encoding="utf-8", errors="replace")

    blocks = [b for b in from_dom(raw) if len(b) >= args.min_len]
    prose = [b for b in blocks if len(b) > 80]

    # Thin prose means the DOM is just player chrome -- go look in the JSON blobs.
    if len(prose) < 3:
        fallback = from_script_blobs(raw)
        if len(fallback) > len(prose):
            print(
                f"[note] DOM pass found little prose; using inline-JSON fallback "
                f"({len(fallback)} blocks)",
                file=sys.stderr,
            )
            blocks = fallback

    if not blocks:
        print(
            "[warn] no lesson text found -- inspect the file by hand before writing "
            "anything; do not invent content",
            file=sys.stderr,
        )
        return 2

    if args.json:
        print(json.dumps(blocks, ensure_ascii=False, indent=2))
    else:
        print(f"[{len(blocks)} blocks from {source.name}]\n", file=sys.stderr)
        print("\n\n".join(blocks))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
