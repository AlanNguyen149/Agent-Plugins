#!/usr/bin/env python3
"""alan my-rules: apply, update, inspect and remove the owner's agent rules.

Rules live in ./rules next to this script:
  *.md   text rules written into ~/.claude/CLAUDE.md and/or ~/.codex/AGENTS.md
         inside one managed region, one marked block per rule.
  *.json settings rules merged into ~/.claude/settings.json or ~/.codex/config.toml,
         with the previous values remembered so `remove` can restore them.

Commands:
  list                         show the catalog and what applies on this machine
  measure                      show the machine profile and resource-guard numbers
  status [--json]              what is applied, up to date, hand-edited or duplicated
  apply [SEL] [--dry-run]      add/update rules (no SEL = re-apply what is applied)
  remove SEL [--dry-run]       take rules out again (SEL may be `all`)

SEL: codes or ids, comma or space separated, case-insensitive (A1,a6 hub-spoke) or all.
Common flags: --home PATH (test against another home), --only claude|codex,
--set KEY=VALUE (override a resource-guard number, kept for later updates),
--allow-duplicate (write a rule even where a hand-written copy was detected).
Standard library only. Never prints secrets: settings files are read for known keys only.
"""

import argparse
import datetime as _dt
import difflib
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parent
RULES_DIR = SKILL_DIR / "rules"
ASSETS_DIR = SKILL_DIR / "assets"

BEGIN = "<!-- alan:my-rules:begin (managed by the alan my-rules skill; change it through the skill) -->"
END = "<!-- alan:my-rules:end -->"
REGION_HEAD = (
    "## Owner rules (alan my-rules)\n\n"
    "Managed by the `alan:my-rules` skill. Run it to update or remove these rules; "
    "hand edits inside this region are overwritten on the next update."
)
RULE_OPEN = "<!-- alan:my-rules:rule {} -->"
RULE_CLOSE = "<!-- alan:my-rules:/rule {} -->"
RULE_RE = re.compile(
    r"<!-- alan:my-rules:rule (\S+) -->\n(.*?)\n<!-- alan:my-rules:/rule \1 -->", re.S
)
EM_DASH = chr(0x2014)


# --------------------------------------------------------------------------- catalog

def _parse_frontmatter(text):
    if not text.startswith("---\n"):
        raise ValueError("missing frontmatter")
    end = text.index("\n---\n", 4)
    meta = {}
    for line in text[4:end].splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip()
    return meta, text[end + 5:]


def load_catalog():
    rules = []
    for p in sorted(RULES_DIR.iterdir()):
        if p.suffix == ".md":
            meta, body = _parse_frontmatter(p.read_text(encoding="utf-8"))
            rules.append({
                "id": meta["id"], "code": meta["code"], "title": meta["title"],
                "order": int(meta.get("order", 500)), "kind": "text",
                "targets": meta.get("targets", "claude codex").split(),
                "requires": meta.get("requires", ""), "detect": meta.get("detect", ""),
                "body": body,
            })
        elif p.suffix == ".json":
            data = json.loads(p.read_text(encoding="utf-8"))
            data.setdefault("order", 900)
            for k in data.get("set", {}):
                if k in data.get("never_touch", []):
                    raise ValueError("%s sets a never_touch key %s" % (p.name, k))
            rules.append(data)
    rules.sort(key=lambda r: r["order"])
    return rules


def select(catalog, sel):
    words = [w for w in re.split(r"[,\s]+", " ".join(sel or [])) if w]
    if any(w.lower() == "all" for w in words):
        return list(catalog)
    out, unknown = [], []
    for w in words:
        hit = [r for r in catalog if w.lower() in (r["id"].lower(), r["code"].lower())]
        if not hit:
            unknown.append(w)
        for r in hit:
            if r not in out:
                out.append(r)
    if unknown:
        sys.exit("Unknown rule(s): %s. Run `list` to see codes and ids." % ", ".join(unknown))
    return sorted(out, key=lambda r: r["order"])


# --------------------------------------------------------------------------- machine

def _run(cmd):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=10).stdout.strip()
    except Exception:
        return ""


def _half(x):
    return round(x * 2) / 2


def _fmt(x):
    return str(int(x)) if float(x).is_integer() else str(x)


def measure(overrides=None):
    system = platform.system().lower()
    os_tag = {"linux": "linux", "darwin": "macos"}.get(system, "other")
    threads = os.cpu_count() or 4
    ram = swap = 0.0
    cpu = platform.processor() or "CPU"
    if os_tag == "linux":
        info = {}
        try:
            for line in Path("/proc/meminfo").read_text().splitlines():
                k, v = line.split(":", 1)
                info[k] = float(v.split()[0])
        except Exception:
            pass
        ram = info.get("MemTotal", 0) / 1024 / 1024
        swap = info.get("SwapTotal", 0) / 1024 / 1024
        try:
            for line in Path("/proc/cpuinfo").read_text().splitlines():
                if line.startswith("model name"):
                    cpu = line.split(":", 1)[1].strip()
                    break
        except Exception:
            pass
    elif os_tag == "macos":
        ram = float(_run(["sysctl", "-n", "hw.memsize"]) or 0) / 1024 ** 3
        cpu = _run(["sysctl", "-n", "machdep.cpu.brand_string"]) or cpu
        m = re.search(r"total = ([\d.]+)M", _run(["sysctl", "vm.swapusage"]))
        swap = float(m.group(1)) / 1024 if m else 0.0
    gpu_desc, vram = "none detected", 0.0
    if shutil.which("nvidia-smi"):
        out = _run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"])
        if out:
            name, mem = [s.strip() for s in out.splitlines()[0].split(",")[:2]]
            vram = float(mem) / 1024
            gpu_desc = "%s %s GiB VRAM" % (name, _fmt(round(vram)))
    elif os_tag == "macos":
        gpu_desc = "integrated (unified memory)"
    ram_start = max(2.0, round(ram * 0.20, 1))
    values = {
        "CPU_MODEL": cpu, "THREADS": str(threads),
        "RAM_GIB": _fmt(round(ram)), "SWAP_GIB": _fmt(round(swap)), "GPU_DESC": gpu_desc,
        "RAM_START": _fmt(ram_start),
        "RAM_KEEP": _fmt(max(1.0, round(ram * 0.15, 1))),
        "SWAP_STOP": _fmt(max(0.5, round(swap * 0.60, 1))),
        "WORKERS": str(max(2, round(threads * 0.70))),
        "LOAD_MAX": str(max(2, round(threads * 0.80))),
        "MEM_MAX": _fmt(max(2.0, _half(ram * 0.45))),
        "SWAP_CMD": _fmt(max(0.5, _half(swap / 3))),
        "VRAM_MAX": _fmt(round(vram * 0.85, 1)) if vram else "0",
        "HEAVY_MAX": "3" if ram >= 12 and threads >= 8 else "2",
    }
    values.update(overrides or {})
    values["CPU_QUOTA"] = str(int(values["WORKERS"]) * 100)
    values["EMDASH_ESCAPE"] = chr(92) + "u2014"
    tags = {os_tag, "nvidia" if vram else "nonvidia"}
    return values, tags


# --------------------------------------------------------------------------- paths/state

class Ctx:
    def __init__(self, home, only=None, overrides=None):
        self.home = Path(home).expanduser()
        self.state_path = self.home / ".config/alan/my-rules/state.json"
        self.state = self._load_state()
        ov = dict(self.state.get("overrides", {}))
        ov.update(overrides or {})
        self.overrides = ov
        self.values, self.tags = measure(ov)
        self.has = {"claude": (self.home / ".claude").is_dir(), "codex": (self.home / ".codex").is_dir()}
        self.only = only
        self.stamp = _dt.datetime.now().strftime("%Y%m%d-%H%M%S")
        self.backed_up = set()

    def _load_state(self):
        try:
            return json.loads(self.state_path.read_text(encoding="utf-8"))
        except Exception:
            return {"version": 1, "applied": {}, "settings_prior": {}, "installed_files": {}, "overrides": {}}

    def save_state(self):
        self.state["overrides"] = self.overrides
        self.state_path.parent.mkdir(parents=True, exist_ok=True)
        self.state_path.write_text(json.dumps(self.state, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    def md_path(self, target):
        return self.home / (".claude/CLAUDE.md" if target == "claude" else ".codex/AGENTS.md")

    def targets(self):
        t = [x for x in ("claude", "codex") if self.has[x]]
        return [x for x in t if not self.only or x == self.only]

    def path(self, p):
        return self.home / p[2:] if p.startswith("~/") else Path(p)

    def backup(self, path):
        if path in self.backed_up or not path.exists():
            return
        rel = str(path.relative_to(self.home)) if str(path).startswith(str(self.home)) else path.name
        dst = self.home / ".config/alan/my-rules/backups" / self.stamp / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, dst)
        self.backed_up.add(path)


def write_file(ctx, path, old, new, dry):
    if old == new:
        return False
    if dry:
        diff = difflib.unified_diff(old.splitlines(True), new.splitlines(True), str(path), str(path) + " (new)")
        sys.stdout.write("".join(diff) + "\n")
        return True
    ctx.backup(path)
    rel = str(path.relative_to(ctx.home)) if str(path).startswith(str(ctx.home)) else str(path)
    created = ctx.state.setdefault("created_files", [])
    if not path.exists():
        created.append(rel)
    elif new.strip() in ("", "{}") and rel in created:
        path.unlink()
        created.remove(rel)
        return True
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(new, encoding="utf-8")
    return True


# --------------------------------------------------------------------------- text rules

def applicable(ctx, rule, target):
    if target not in rule.get("targets", []):
        return False, "not for %s" % target
    if rule.get("requires") == "both" and not (ctx.has["claude"] and ctx.has["codex"]):
        return False, "needs both Claude and Codex on this machine"
    if rule["id"] == "resource-guard" and not ctx.tags & {"linux", "macos"}:
        return False, "resource guard supports Linux and macOS only"
    return True, ""


def render(ctx, rule, target):
    tags = ctx.tags | {target}
    out, active = [], True
    for line in rule["body"].splitlines():
        s = line.strip()
        if s.startswith(":::"):
            want = s[3:].split()
            active = all(t in tags for t in want) if want else True
            continue
        if active:
            out.append(line.rstrip())
    text = "\n".join(out).strip("\n")
    text = re.sub(r"\n{3,}", "\n\n", text)

    def sub(m):
        key = m.group(1)
        if key not in ctx.values:
            raise KeyError("rule %s uses unknown placeholder %s" % (rule["id"], key))
        return ctx.values[key]

    text = re.sub(r"\{\{([A-Z_]+)\}\}", sub, text)
    if EM_DASH in text:
        raise ValueError("rule %s renders an em dash" % rule["id"])
    return text


def split_region(content):
    """Return (before, region_rules dict, after, found)."""
    b = content.find(BEGIN)
    e = content.find(END, b + 1) if b >= 0 else -1
    if b < 0 or e < 0:
        return content, {}, "", False
    region = content[b:e]
    rules = {m.group(1): m.group(2) for m in RULE_RE.finditer(region)}
    return content[:b], rules, content[e + len(END):], True


def build_region(blocks):
    parts = [BEGIN, REGION_HEAD, ""]
    for rid, text in blocks:
        parts.append("%s\n%s\n%s\n" % (RULE_OPEN.format(rid), text, RULE_CLOSE.format(rid)))
    parts.append(END)
    return "\n".join(parts)


def join_region(before, region, after):
    before = before.rstrip("\n")
    after = after.lstrip("\n")
    if region is None:
        if before and after:
            return before + "\n\n" + after
        return (before or after).rstrip("\n") + "\n" if (before or after) else ""
    head = before + "\n\n" if before else ""
    tail = "\n\n" + after if after else "\n"
    return head + region + tail


def order_blocks(catalog, rules):
    order = {r["id"]: r["order"] for r in catalog}
    return sorted(rules.items(), key=lambda kv: (order.get(kv[0], 10 ** 6), kv[0]))


def detect_dupes(rule, content):
    """Lines outside the managed region that look like a hand-written copy of the rule."""
    pat = rule.get("detect")
    if not pat:
        return []
    rx = re.compile(pat, re.I)
    hits, inside = [], False
    for i, line in enumerate(content.splitlines(), 1):
        if BEGIN in line:
            inside = True
        if not inside and rx.search(line):
            hits.append("%d: %s" % (i, line.strip()[:90]))
        if END in line:
            inside = False
    return hits


# --------------------------------------------------------------------------- settings rules

def _get(d, path):
    for k in path:
        if not isinstance(d, dict) or k not in d:
            return False, None
        d = d[k]
    return True, d


def _set(d, path, value):
    for k in path[:-1]:
        d = d.setdefault(k, {})
    d[path[-1]] = value


def _del(d, path):
    stack = []
    for k in path[:-1]:
        stack.append((d, k))
        d = d.get(k, {})
    d.pop(path[-1], None)
    for parent, k in reversed(stack):
        if parent.get(k) == {}:
            parent.pop(k)


def _leaves(obj, prefix=()):
    for k, v in obj.items():
        if isinstance(v, dict):
            yield from _leaves(v, prefix + (k,))
        else:
            yield prefix + (k,), v


def settings_available(ctx, rule):
    tgt = "claude" if rule["kind"] == "claude-settings" else "codex"
    if not ctx.has[tgt]:
        return False, "%s is not installed here" % tgt
    if ctx.only and ctx.only != tgt:
        return False, "skipped by --only"
    return True, ""


def json_settings(ctx, rule, mode, dry, report):
    path = ctx.path(rule["file"])
    raw = path.read_text(encoding="utf-8") if path.exists() else "{}"
    data = json.loads(raw or "{}")
    prior = ctx.state["settings_prior"].setdefault(rule["id"], {})
    for p, want in _leaves(rule["set"]):
        key = "/".join(p)
        exists, cur = _get(data, p)
        if mode == "status":
            report.append("  %s: %s" % (key, "ok" if exists and cur == want else "differs (now %r, rule %r)" % (cur if exists else "unset", want)))
        elif mode == "apply":
            if key not in prior:
                prior[key] = {"existed": exists, "value": cur}
            _set(data, p, want)
        elif mode == "remove":
            if key not in prior:
                continue
            if exists and cur == want:
                if prior[key]["existed"]:
                    _set(data, p, prior[key]["value"])
                else:
                    _del(data, p)
            else:
                report.append("  %s changed since apply, left as is" % key)
    if mode == "remove":
        ctx.state["settings_prior"].pop(rule["id"], None)
    if mode == "status":
        return False
    if path.exists() and json.loads(raw or "{}") == data:
        return False
    return write_file(ctx, path, raw if path.exists() else "", json.dumps(data, indent=2, ensure_ascii=False) + "\n", dry)


def _toml_val(v):
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return str(v)
    return json.dumps(v)


def toml_settings(ctx, rule, mode, dry, report):
    path = ctx.path(rule["file"])
    raw = path.read_text(encoding="utf-8") if path.exists() else ""
    lines = raw.splitlines()
    first_table = next((i for i, l in enumerate(lines) if l.lstrip().startswith("[")), len(lines))
    prior = ctx.state["settings_prior"].setdefault(rule["id"], {})
    for key, want in rule["set"].items():
        want_line = "%s = %s" % (key, _toml_val(want))
        rx = re.compile(r"^\s*%s\s*=" % re.escape(key))
        idx = next((i for i in range(first_table) if rx.match(lines[i])), None)
        cur = lines[idx] if idx is not None else None
        if mode == "status":
            report.append("  %s: %s" % (key, "ok" if cur and cur.strip() == want_line else "differs (now %s)" % (cur.strip() if cur else "unset")))
        elif mode == "apply":
            if key not in prior:
                prior[key] = {"line": cur}
            if idx is not None:
                lines[idx] = want_line
            else:
                at = first_table
                while at > 0 and not lines[at - 1].strip():
                    at -= 1
                lines.insert(at, want_line)
                first_table += 1
        elif mode == "remove":
            if key not in prior:
                continue
            if cur is not None and cur.strip() == want_line:
                if prior[key]["line"] is None:
                    del lines[idx]
                    first_table -= 1
                else:
                    lines[idx] = prior[key]["line"]
            else:
                report.append("  %s changed since apply, left as is" % key)
    if mode == "remove":
        ctx.state["settings_prior"].pop(rule["id"], None)
    if mode != "status":
        new = "\n".join(lines) + "\n" if lines else ""
        return write_file(ctx, path, raw, new, dry)
    return False


def settings_rule(ctx, rule, mode, dry, report):
    fn = json_settings if rule["kind"] == "claude-settings" else toml_settings
    return fn(ctx, rule, mode, dry, report)


# --------------------------------------------------------------------------- side effects

SYNC_REL = ".codex/sync-skills-to-claude.sh"


def _sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def install_sync(ctx, dry, report):
    dst = ctx.home / SYNC_REL
    src = ASSETS_DIR / "sync-skills-to-claude.sh"
    if dst.exists():
        report.append("  %s already exists, kept as is" % ("~/" + SYNC_REL))
        return
    report.append("  install ~/%s" % SYNC_REL)
    if not dry:
        shutil.copy2(src, dst)
        dst.chmod(0o755)
        ctx.state["installed_files"][SYNC_REL] = _sha(dst)


def uninstall_sync(ctx, dry, report):
    dst = ctx.home / SYNC_REL
    sha = ctx.state["installed_files"].get(SYNC_REL)
    if not sha or not dst.exists():
        return
    if _sha(dst) != sha:
        report.append("  ~/%s was changed after install, kept" % SYNC_REL)
        return
    report.append("  remove ~/%s (installed by this skill)" % SYNC_REL)
    if not dry:
        dst.unlink()
        ctx.state["installed_files"].pop(SYNC_REL, None)


# --------------------------------------------------------------------------- commands

def cmd_list(ctx, catalog, args):
    print("Targets here: claude=%s codex=%s  (home %s)" % (ctx.has["claude"], ctx.has["codex"], ctx.home))
    for r in catalog:
        if r["kind"] == "text":
            where = []
            for t in ("claude", "codex"):
                ok, why = applicable(ctx, r, t)
                if t in r["targets"]:
                    where.append(t if ok and ctx.has[t] else "%s(no: %s)" % (t, why or "not installed"))
            info = ", ".join(where)
        else:
            ok, why = settings_available(ctx, r)
            info = r["file"] if ok else "no: " + why
        mark = "*" if r["id"] in ctx.state["applied"] else " "
        print("%s %-4s %-26s %s  [%s]" % (mark, r["code"], r["id"], r["title"], info))
    print("(* = applied)")


def cmd_measure(ctx, catalog, args):
    print(json.dumps({"tags": sorted(ctx.tags), "values": ctx.values}, indent=2, ensure_ascii=False))


def cmd_status(ctx, catalog, args):
    result = []
    files = {}
    for t in ctx.targets():
        p = ctx.md_path(t)
        raw = p.read_text(encoding="utf-8") if p.exists() else ""
        files[t] = split_region(raw) + (raw,)
    for r in catalog:
        entry = {"code": r["code"], "id": r["id"], "applied": r["id"] in ctx.state["applied"], "targets": {}}
        if r["kind"] == "text":
            for t in ctx.targets():
                ok, why = applicable(ctx, r, t)
                if not ok:
                    continue
                before, rules, after, _, raw = files[t]
                st = {}
                if r["id"] in rules:
                    st["state"] = "up to date" if rules[r["id"]] == render(ctx, r, t) else "differs (outdated or hand-edited)"
                else:
                    st["state"] = "absent"
                d = detect_dupes(r, raw)
                if d:
                    st["hand_written_copy"] = d
                entry["targets"][t] = st
        else:
            ok, why = settings_available(ctx, r)
            rep = []
            if ok:
                settings_rule(ctx, r, "status", True, rep)
            entry["settings"] = rep or [why]
        result.append(entry)
    for t, (b, rules, a, found, _raw) in files.items():
        stray = [rid for rid in rules if rid not in {r["id"] for r in catalog}]
        if stray:
            result.append({"code": "?", "id": ",".join(stray), "note": "blocks in %s not in catalog" % t})
    if args.json:
        print(json.dumps(result, indent=2, ensure_ascii=False))
        return
    for e in result:
        if "note" in e:
            print("?    %s: %s" % (e["id"], e["note"]))
            continue
        line = "%s %-4s %-26s" % ("*" if e["applied"] else " ", e["code"], e["id"])
        parts = ["%s: %s" % (t, s["state"]) for t, s in e["targets"].items()]
        print(line + " " + " | ".join(parts))
        for t, s in e["targets"].items():
            for d in s.get("hand_written_copy", []):
                print("       hand-written copy in %s line %s" % (ctx.md_path(t), d))
        for s in e.get("settings", []):
            print("     " + s)


def _text_pass(ctx, catalog, chosen, mode, args):
    placed = set()
    for t in ctx.targets():
        p = ctx.md_path(t)
        old = p.read_text(encoding="utf-8") if p.exists() else ""
        before, rules, after, found = split_region(old)
        report = []
        for r in chosen:
            if r["kind"] != "text":
                continue
            ok, why = applicable(ctx, r, t)
            if mode == "apply":
                if not ok:
                    if t in r["targets"]:
                        report.append("  skip %s: %s" % (r["code"], why))
                    continue
                dupes = detect_dupes(r, old)
                if dupes and not args.allow_duplicate:
                    report.append("  skip %s: hand-written copy found (%s); remove it or pass --allow-duplicate" % (r["code"], dupes[0]))
                    continue
                text = render(ctx, r, t)
                report.append("  %s %s" % ("update" if r["id"] in rules else "add", r["code"]) if rules.get(r["id"]) != text else "  %s already up to date" % r["code"])
                rules[r["id"]] = text
            else:
                if r["id"] in rules:
                    del rules[r["id"]]
                    report.append("  remove %s" % r["code"])
        region = build_region(order_blocks(catalog, rules)) if rules else None
        new = join_region(before, region, after) if (rules or found) else old
        print("%s (%s):" % (p, t))
        print("\n".join(report) if report else "  nothing to do")
        write_file(ctx, p, old, new, args.dry_run)
        placed |= set(rules)
    return placed


def cmd_apply(ctx, catalog, args):
    if args.rules:
        chosen = select(catalog, args.rules)
    else:
        ids = list(ctx.state["applied"])
        if not ids:
            sys.exit("Nothing applied yet: name the rules to apply (codes or ids, or `all`).")
        chosen = [r for r in catalog if r["id"] in ids]
    placed = _text_pass(ctx, catalog, chosen, "apply", args)
    for r in chosen:
        if r["kind"] == "text":
            if r["id"] == "shared-skills" and ctx.has["claude"] and ctx.has["codex"]:
                rep = []
                install_sync(ctx, args.dry_run, rep)
                print("\n".join(rep))
            continue
        ok, why = settings_available(ctx, r)
        if not ok:
            print("%s: skip %s (%s)" % (r["file"], r["code"], why))
            continue
        rep = []
        settings_rule(ctx, r, "apply", args.dry_run, rep)
        print("%s: apply %s" % (r["file"], r["code"]) + ("\n" + "\n".join(rep) if rep else ""))
    if not args.dry_run:
        now = _dt.datetime.now().isoformat(timespec="seconds")
        for r in chosen:
            if r["kind"] == "text":
                done = r["id"] in placed
            else:
                done = ["settings"] if settings_available(ctx, r)[0] else []
            if done:
                ctx.state["applied"][r["id"]] = {"code": r["code"], "applied_at": now}
        ctx.state["machine"] = {"tags": sorted(ctx.tags), "values": {k: v for k, v in ctx.values.items() if k != "EMDASH_ESCAPE"}}
        ctx.save_state()
        if ctx.backed_up:
            print("Backups: %s" % (ctx.home / ".config/alan/my-rules/backups" / ctx.stamp))
    else:
        ctx.state = ctx._load_state()
        print("(dry run: nothing written)")


def cmd_remove(ctx, catalog, args):
    if not args.rules:
        sys.exit("Name the rules to remove (codes or ids, or `all`).")
    chosen = select(catalog, args.rules)
    _text_pass(ctx, catalog, chosen, "remove", args)
    for r in chosen:
        if r["kind"] == "text":
            if r["id"] == "shared-skills":
                rep = []
                uninstall_sync(ctx, args.dry_run, rep)
                if rep:
                    print("\n".join(rep))
            continue
        if r["id"] not in ctx.state["settings_prior"]:
            continue
        ok, why = settings_available(ctx, r)
        if not ok:
            continue
        rep = []
        settings_rule(ctx, r, "remove", args.dry_run, rep)
        print("%s: restore %s" % (r["file"], r["code"]) + ("\n" + "\n".join(rep) if rep else ""))
    if not args.dry_run:
        for r in chosen:
            ctx.state["applied"].pop(r["id"], None)
        ctx.save_state()
        if ctx.backed_up:
            print("Backups: %s" % (ctx.home / ".config/alan/my-rules/backups" / ctx.stamp))
    else:
        print("(dry run: nothing written)")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", choices=["list", "measure", "status", "apply", "remove"])
    ap.add_argument("rules", nargs="*")
    ap.add_argument("--home", default=str(Path.home()))
    ap.add_argument("--only", choices=["claude", "codex"])
    ap.add_argument("--set", action="append", default=[], metavar="KEY=VALUE")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--allow-duplicate", action="store_true")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args(argv)
    overrides = {}
    for kv in args.set:
        k, _, v = kv.partition("=")
        if not v or not re.fullmatch(r"[A-Z_]+", k):
            sys.exit("--set expects KEY=VALUE with an upper-case key, got %r" % kv)
        overrides[k] = v
    ctx = Ctx(args.home, args.only, overrides)
    catalog = load_catalog()
    {"list": cmd_list, "measure": cmd_measure, "status": cmd_status,
     "apply": cmd_apply, "remove": cmd_remove}[args.command](ctx, catalog, args)


if __name__ == "__main__":
    main()
