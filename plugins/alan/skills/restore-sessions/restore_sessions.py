#!/usr/bin/env python3
"""Rebuild the Claude Desktop left-sidebar index from every Claude Code transcript
on this machine, harvesting titles/state from all accounts that ever indexed them.

Why this exists
---------------
Conversations and the sidebar live in two different places:

  transcripts (the real content, account-agnostic)
      ~/.claude/projects/<encoded-cwd>/<cliSessionId>.jsonl
  sidebar index (per account + org)
      ~/.config/Claude/claude-code-sessions/<accountUuid>/<orgUuid>/local_<uuid>.json

Switching Claude accounts does NOT migrate the index, so prior work looks lost even
though every transcript is intact. This script regenerates index entries for the
ACTIVE account from the transcripts themselves.

Sessions the user already threw away are NOT restored by default: anything the app
deleted (it leaves a `*.desktop-released.json` marker next to the transcript) and
anything archived under any account is skipped unless explicitly asked for with
--include-deleted / --include-archived. Restoring a sidebar means restoring the
sidebar the user had, not every conversation that ever existed.

Only additive: it creates new index files, and clears `*.desktop-released.json`
transcript-deletion markers for sessions it re-indexes (backing them up first).
Nothing else is modified or deleted. Every run writes a manifest and an undo script.
"""
import argparse, datetime, glob, json, os, re, shutil, sys, uuid

HOME = os.path.expanduser("~")
PROJ = os.path.join(HOME, ".claude", "projects")
SESS_ROOT = os.path.join(HOME, ".config", "Claude", "claude-code-sessions")
CONFIG = os.path.join(HOME, ".config", "Claude", "config.json")
LOG = os.path.join(HOME, ".config", "Claude", "logs", "main.log")
BACKUPS = os.path.join(HOME, ".claude", "backups")


# ---------------------------------------------------------------- target account

def resolve_target(org_override=None):
    """Return (accountUuid, orgUuid, dirpath) for the account the app is signed into."""
    if not os.path.exists(CONFIG):
        sys.exit(f"not found: {CONFIG} — is Claude Desktop installed for this user?")
    acct = json.load(open(CONFIG)).get("lastKnownAccountUuid")
    if not acct:
        sys.exit("config.json has no lastKnownAccountUuid — sign in to Claude Desktop once, then re-run")
    base = os.path.join(SESS_ROOT, acct)
    if org_override:
        d = os.path.join(base, org_override)
        os.makedirs(d, exist_ok=True)
        return acct, org_override, d
    orgs = sorted((p for p in glob.glob(os.path.join(base, "*")) if os.path.isdir(p)),
                  key=os.path.getmtime, reverse=True)
    if not orgs:
        sys.exit(f"no org directory under {base} — open Claude Desktop once so it "
                 f"creates one, or pass --org <uuid>")
    if len(orgs) > 1:
        print(f"note: {len(orgs)} org dirs under this account; using most recently "
              f"active ({os.path.basename(orgs[0])}). Override with --org.")
    return acct, os.path.basename(orgs[0]), orgs[0]


# ---------------------------------------------------------------- title sources

CMD_RE = re.compile(r"<command-(name|message|args)>(.*?)</command-\1>", re.S)
STRIP_RE = re.compile(r"<(system-reminder|local-command-stdout|command-stdout)>.*?</\1>", re.S)
TAG_RE = re.compile(r"<[^>]+>")


def derive_title(text, limit=70):
    """Best-effort title from a raw first user message."""
    if not text:
        return None
    t = STRIP_RE.sub(" ", text)
    parts = CMD_RE.findall(t)
    if parts:
        name = next((v for k, v in parts if k == "name"), "")
        args = next((v for k, v in parts if k == "args"), "")
        cand = f"{name} {args}".strip()
        if cand:
            t = cand
    t = re.sub(r"\s+", " ", TAG_RE.sub(" ", t)).strip()
    if not t:
        return None
    return t[:limit].rstrip() + ("…" if len(t) > limit else "")


def harvest_all_accounts():
    """cliSessionId -> best existing index entry from ANY account.

    These carry human-set titles, starred/archived state and the group the user
    filed the session under, so they beat anything we can infer.
    """
    best = {}
    for p in glob.glob(os.path.join(SESS_ROOT, "*", "*", "local_*.json")):
        try:
            d = json.load(open(p))
        except Exception:
            continue
        cli = d.get("cliSessionId")
        if not cli:
            continue
        d["_path"] = p
        d["_acct"] = p.split(os.sep)[-3]
        d["_org"] = p.split(os.sep)[-2]
        prev = best.get(cli)
        # prefer a user-set title, then the more recently active entry
        rank = (d.get("titleSource") == "user", d.get("lastActivityAt") or 0)
        if prev is None or rank > (prev.get("titleSource") == "user",
                                   prev.get("lastActivityAt") or 0):
            best[cli] = d
    return best


def harvest_links():
    """cliSessionId -> parent/child linkage, from any account's entries.

    A child (side session, fork) records its parent as a *local_* sidebar id in
    ``spawnedFrom.sessionId`` / ``forkedFromSessionId``. Local ids are minted per
    entry, so to carry the tree to a new account we resolve the parent to its
    cliSessionId here and re-point it at the new local id when writing.
    """
    byid, ents = {}, []
    for p in glob.glob(os.path.join(SESS_ROOT, "*", "*", "local_*.json")):
        try:
            d = json.load(open(p))
        except Exception:
            continue
        byid[d.get("sessionId")] = d
        ents.append(d)
    links = {}
    for d in ents:
        cli = d.get("cliSessionId")
        sf = d.get("spawnedFrom")
        ff = d.get("forkedFromSessionId")
        if not cli or not (sf or ff):
            continue
        parent_local = (sf or {}).get("sessionId") or ff
        parent = byid.get(parent_local)
        parent_cli = parent.get("cliSessionId") if parent else None
        cand = dict(parentCli=parent_cli, parentLocal=parent_local,
                    spawnedFrom=sf, forkedFrom=ff,
                    parentTitle=(parent or {}).get("title"))
        # several accounts can hold an entry for one conversation; keep the one
        # that still resolves its parent
        if cli not in links or (parent_cli and not links[cli]["parentCli"]):
            links[cli] = cand
    return links


def harvest_log_titles():
    """cliSessionId -> title, reconstructed from the desktop app's own log.

    Recovers titles for sessions whose index entry was already deleted.
    """
    if not os.path.exists(LOG):
        return {}
    re_map = re.compile(r"Mapping internal session (local_[0-9a-f-]+) to CLI session ([0-9a-f-]+)")
    re_title = re.compile(r'LocalSessions\.updateSession: sessionId=(local_[0-9a-f-]+), options=(\{.*\})\s*$')
    maps, titles = {}, {}
    for line in open(LOG, errors="replace"):
        m = re_map.search(line)
        if m:
            maps[m.group(1)] = m.group(2)
        m = re_title.search(line)
        if m:
            try:
                o = json.loads(m.group(2))
            except Exception:
                continue
            if o.get("title"):
                titles[m.group(1)] = o["title"]
    return {cli: titles[loc] for loc, cli in maps.items() if loc in titles}


# ---------------------------------------------------------------- transcripts

def ts_ms(iso):
    if not iso:
        return None
    try:
        return int(datetime.datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp() * 1000)
    except Exception:
        return None


def scan_transcript(path):
    """One pass over a .jsonl transcript, collecting what the sidebar needs."""
    cwd = ai_title = first_user = first_ts = last_ts = model = branch = None
    n_user = n_asst = 0
    for line in open(path, errors="replace"):
        line = line.strip()
        if not line:
            continue
        try:
            d = json.loads(line)
        except Exception:
            continue
        t = d.get("type")
        if not cwd and d.get("cwd"):
            cwd = d["cwd"]
        if not branch and d.get("gitBranch"):
            branch = d["gitBranch"]
        if t == "ai-title" and d.get("aiTitle"):
            ai_title = d["aiTitle"]
        if d.get("timestamp"):
            if first_ts is None:
                first_ts = d["timestamp"]
            last_ts = d["timestamp"]
        if d.get("isSidechain"):
            continue          # subagent turns are not the session
        if t == "user":
            n_user += 1
            if first_user is None:
                c = (d.get("message") or {}).get("content")
                if isinstance(c, list):
                    c = " ".join(x.get("text", "") for x in c if isinstance(x, dict))
                first_user = c or ""
        elif t == "assistant":
            n_asst += 1
            m = (d.get("message") or {}).get("model")
            if m:
                model = m
    return dict(cwd=cwd, aiTitle=ai_title, firstUser=first_user, branch=branch,
                firstTs=first_ts, lastTs=last_ts, model=model,
                nUser=n_user, nAsst=n_asst)


# ---------------------------------------------------------------- release markers

SUFFIX = ".desktop-released.json"


def harvest_released():
    """cliSessionId -> marker path, for every transcript the app released.

    The app writes one of these when the user deletes a session, handing the
    transcript to the 30-day GC. It is the only durable, cliSessionId-keyed record
    that a session was deleted — the `deleted_<uuid>` tombstones next to the index
    only name the local session id, which a re-import has already replaced with a
    fresh uuid. So this is what "the user deleted this" means here.
    """
    return {os.path.basename(p)[:-len(SUFFIX)]: p
            for p in glob.glob(os.path.join(PROJ, "*", "*" + SUFFIX))}


# ---------------------------------------------------------------- main

def build_plan(target_acct, target_org, only=None, include_empty=False,
               since=None, project=None, min_turns=1,
               include_deleted=False, include_archived=False,
               active_elsewhere=False):
    from_accounts = harvest_all_accounts()
    links = harvest_links()
    # conversations that still have a NON-archived entry under some other
    # account/org: "active over there"
    active_else = set()
    # every conversation that already has an entry in the TARGET sidebar. Built
    # from the target dir itself, not from from_accounts: that keeps one "best"
    # entry per conversation, which can be another account's (user-set title),
    # and then a re-run would write a duplicate.
    active = set()
    for p in glob.glob(os.path.join(SESS_ROOT, "*", "*", "local_*.json")):
        try:
            d = json.load(open(p))
        except Exception:
            continue
        a, o = p.split(os.sep)[-3], p.split(os.sep)[-2]
        if not d.get("cliSessionId"):
            continue
        if (a, o) == (target_acct, target_org):
            active.add(d["cliSessionId"])
        elif not d.get("isArchived"):
            active_else.add(d["cliSessionId"])
    from_log = harvest_log_titles()
    released = harvest_released()

    plan, skipped = [], []
    for path in sorted(glob.glob(os.path.join(PROJ, "*", "*.jsonl"))):
        cli = os.path.basename(path)[:-6]
        if only and cli != only:
            continue
        if cli in active:
            skipped.append((cli, "already in the active account's sidebar"))
            continue
        # the user deleted this one; putting it back is not "restoring the sidebar"
        if cli in released and not include_deleted:
            skipped.append((cli, "deleted in the app (--include-deleted)"))
            continue
        if active_elsewhere and cli not in active_else:
            skipped.append((cli, "not active under another account (--active-elsewhere)"))
            continue
        meta = scan_transcript(path)
        if not meta["cwd"]:
            skipped.append((cli, "no cwd recorded in transcript"))
            continue
        if not include_empty and (meta["nUser"] == 0 or meta["nAsst"] == 0):
            skipped.append((cli, f"nothing to resume (user={meta['nUser']} asst={meta['nAsst']})"))
            continue
        if meta["nUser"] < min_turns:
            skipped.append((cli, f"under --min-turns ({meta['nUser']} < {min_turns})"))
            continue
        if project and project.lower() not in meta["cwd"].lower():
            skipped.append((cli, f"--project filter"))
            continue

        prior = from_accounts.get(cli)
        # archived means "filed away", and it stays filed away unless asked for
        if prior and prior.get("isArchived") and not include_archived \
                and not active_elsewhere:
            skipped.append((cli, "archived (--include-archived)"))
            continue
        if prior and prior.get("title"):
            title, src = prior["title"], f"account:{prior['_acct'][:8]}"
        elif from_log.get(cli):
            title, src = from_log[cli], "app-log"
        elif meta["aiTitle"]:
            title, src = meta["aiTitle"], "ai-title"
        else:
            title = derive_title(meta["firstUser"]) or os.path.basename(meta["cwd"])
            src = "first-message"

        created = ts_ms(meta["firstTs"]) or int(os.path.getmtime(path) * 1000)
        last = ts_ms(meta["lastTs"]) or created
        if since is not None and last < since:
            skipped.append((cli, "older than --since"))
            continue
        plan.append(dict(
            cli=cli, path=path, cwd=meta["cwd"], title=title, titleSrc=src,
            titleSource="user" if src.startswith("account:") and
                        prior.get("titleSource") == "user" else "auto",
            created=created, last=last,
            model=meta["model"] or (prior or {}).get("model") or "claude-opus-5",
            effort=(prior or {}).get("effort") or "high",
            archived=False if active_elsewhere
                     else bool((prior or {}).get("isArchived")),
            link=links.get(cli),
            starred=bool((prior or {}).get("isStarred")),
            nUser=meta["nUser"], branch=meta["branch"],
            priorAcct=prior["_acct"][:8] if prior else None,
            released=released.get(cli),
        ))
    plan.sort(key=lambda r: r["last"])
    return plan, skipped


def write_entries(plan, target, stamp):
    outdir = os.path.join(BACKUPS, f"session-restore-{stamp}")
    reldir = os.path.join(outdir, "released-backup")
    os.makedirs(reldir, exist_ok=True)

    # ids first, so a child can point at a parent restored in the same run
    sid_by_cli = {r["cli"]: "local_" + str(uuid.uuid4()) for r in plan}
    # parents that already have an entry in the target sidebar keep that id
    existing = {}
    for p in glob.glob(os.path.join(target, "local_*.json")):
        try:
            d = json.load(open(p))
        except Exception:
            continue
        if d.get("cliSessionId"):
            existing[d["cliSessionId"]] = d["sessionId"]

    written = []
    for r in plan:
        sid = sid_by_cli[r["cli"]]
        entry = {
            "sessionId": sid,
            "cliSessionId": r["cli"],
            "cwd": r["cwd"],
            "originCwd": r["cwd"],
            "createdAt": r["created"],
            "lastActivityAt": r["last"],
            "lastFocusedAt": r["last"],
            "model": r["model"],
            "effort": r["effort"],
            "isArchived": r["archived"],
            "title": r["title"],
            "titleSource": r["titleSource"],
            "permissionMode": "default",
            "alwaysAllowedReasons": [],
            "sessionPermissionUpdates": [],
            "classifierSummaryEnabled": True,
            "reportFindingsCard": True,
            "spawnSeed": {},
        }
        if r["starred"]:
            entry["isStarred"] = True
        linked_to = None
        lk = r.get("link")
        if lk:
            pcli = lk["parentCli"]
            new_parent = sid_by_cli.get(pcli) or existing.get(pcli)
            if new_parent:
                if lk["spawnedFrom"]:
                    entry["spawnedFrom"] = dict(lk["spawnedFrom"], sessionId=new_parent)
                if lk["forkedFrom"]:
                    entry["forkedFromSessionId"] = new_parent
                linked_to = new_parent
            else:
                print(f"  warn: parent of '{r['title'][:40]}' "
                      f"({lk['parentTitle'] or lk['parentLocal']}) is not in the "
                      f"sidebar; tree link dropped")
        r["linkedTo"] = linked_to
        dest = os.path.join(target, sid + ".json")
        with open(dest, "w") as f:
            json.dump(entry, f, indent=1)
        os.chmod(dest, 0o600)

        # a session flagged for transcript GC must be un-flagged, or the content
        # we just re-indexed gets collected out from under the new entry
        rel_backup = None
        if r["released"]:
            rel_backup = os.path.join(
                reldir, os.path.relpath(r["released"], PROJ).replace(os.sep, "__"))
            shutil.copy2(r["released"], rel_backup)
            os.remove(r["released"])

        written.append(dict(file=dest, sessionId=sid, cliSessionId=r["cli"],
                            title=r["title"], cwd=r["cwd"],
                            parentSessionId=linked_to,
                            releaseMarkerCleared=rel_backup))

    json.dump(written, open(os.path.join(outdir, "restore-manifest.json"), "w"), indent=1)
    undo = os.path.join(outdir, "undo-restore.sh")
    with open(undo, "w") as f:
        f.write(UNDO_SH)
    os.chmod(undo, 0o755)
    return outdir, written


UNDO_SH = r'''#!/usr/bin/env bash
# Reverts one session-restore run: deletes the sidebar entries it created and
# restores the transcript release markers it cleared. Quit Claude Desktop first.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
python3 - "$HERE" <<'PY'
import json, os, shutil, sys
here = sys.argv[1]
man = json.load(open(os.path.join(here, "restore-manifest.json")))
proj = os.path.expanduser("~/.claude/projects")
removed = restored = 0
for m in man:
    if os.path.exists(m["file"]):
        os.remove(m["file"]); removed += 1
    b = m.get("releaseMarkerCleared")
    if b and os.path.exists(b):
        dest = os.path.join(proj, os.path.basename(b).replace("__", os.sep, 1))
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.copy2(b, dest); restored += 1
print(f"removed {removed} sidebar entries, restored {restored} release markers")
print("restart Claude Desktop to see the change")
PY
'''


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--apply", action="store_true",
                    help="write the entries (default is a dry run)")
    ap.add_argument("--org", help="target org uuid, if the account has more than one")
    ap.add_argument("--only", metavar="CLI_SESSION_ID", help="restore just this transcript")
    ap.add_argument("--include-empty", action="store_true",
                    help="also restore transcripts with no assistant reply")
    ap.add_argument("--include-deleted", action="store_true",
                    help="also restore sessions the user deleted in the app "
                         "(off by default; this un-flags their transcripts for GC)")
    ap.add_argument("--include-archived", action="store_true",
                    help="also restore sessions archived under any account (off by default)")
    ap.add_argument("--include-all", action="store_true",
                    help="shorthand for --include-deleted --include-archived --include-empty")
    ap.add_argument("--active-elsewhere", action="store_true",
                    help="only restore conversations that still have a non-archived "
                         "entry under another account/org (implies skipping archived)")
    ap.add_argument("--quiet", action="store_true", help="summary only, no per-session list")
    ap.add_argument("--since", metavar="YYYY-MM-DD",
                    help="only sessions last active on or after this date")
    ap.add_argument("--project", metavar="SUBSTR",
                    help="only sessions whose cwd contains this (case-insensitive)")
    ap.add_argument("--min-turns", type=int, default=1, metavar="N",
                    help="skip sessions with fewer than N user turns (default 1)")
    ap.add_argument("--limit", type=int, default=0, metavar="N",
                    help="restore only the N most recently active matches")
    args = ap.parse_args()

    since = None
    if args.since:
        try:
            since = int(datetime.datetime.strptime(args.since, "%Y-%m-%d").timestamp() * 1000)
        except ValueError:
            sys.exit("--since needs YYYY-MM-DD")

    acct, org, target = resolve_target(args.org)
    print(f"account/org : {acct}/{org}")
    print(f"sidebar dir : {target}")
    print(f"transcripts : {PROJ}\n")

    inc_deleted = args.include_deleted or args.include_all
    inc_archived = args.include_archived or args.include_all
    plan, skipped = build_plan(acct, org, args.only,
                               args.include_empty or args.include_all,
                               since, args.project, args.min_turns,
                               inc_deleted, inc_archived, args.active_elsewhere)
    if args.limit:
        dropped = len(plan) - args.limit
        plan = plan[-args.limit:]
        if dropped > 0:
            print(f"--limit {args.limit}: keeping the {len(plan)} most recent, "
                  f"{dropped} older matches left out\n")
    print(f"{len(plan)} to restore, {len(skipped)} skipped\n")

    # held back on purpose — say so up front, not buried in the skipped list,
    # because these are the two the user is most likely to want a say in
    n_del = sum(1 for _, why in skipped if why.startswith("deleted in the app"))
    n_arch = sum(1 for _, why in skipped if why.startswith("archived"))
    for n, what, flag in ((n_del, "deleted in the app", "--include-deleted"),
                          (n_arch, "archived", "--include-archived")):
        if n:
            print(f"  held back: {n:4}  {what:<20}— add {flag} to restore them")
    if n_del or n_arch:
        print()

    if plan and not args.quiet:
        for r in plan:
            when = datetime.datetime.fromtimestamp(r["last"] / 1000).strftime("%Y-%m-%d %H:%M")
            flags = "".join(["A" if r["archived"] else "", "*" if r["starred"] else "",
                             "!" if r["released"] else ""])
            print(f"  {when} {flags:3} {r['nUser']:4}t  {r['title'][:50]:52} "
                  f"{r['cwd'].replace(HOME, '~')}")
            lk = r.get("link")
            if lk:
                print(f"{'':27}↳ child of: {lk['parentTitle'] or lk['parentLocal']}")
        print("\n  flags: A=archived  *=starred  !=transcript was flagged for deletion")

    by_src = {}
    for r in plan:
        by_src[r["titleSrc"]] = by_src.get(r["titleSrc"], 0) + 1
    if by_src:
        print("\ntitles from: " + ", ".join(f"{k}={v}" for k, v in sorted(by_src.items())))
    n_rel = sum(1 for r in plan if r["released"])
    if n_rel:
        print(f"transcript-deletion flags to clear: {n_rel}")

    if skipped and not args.quiet:
        print("\nskipped:")
        for cli, why in skipped:
            print(f"  {cli}  {why}")

    if not args.apply:
        print("\ndry run — re-run with --apply to write")
        return

    if not plan:
        print("nothing to do; sidebar already covers every transcript")
        return

    stamp = datetime.datetime.now().strftime("%Y-%m-%d-%H%M%S")
    outdir, written = write_entries(plan, target, stamp)
    print(f"\nwrote {len(written)} sidebar entries")
    print(f"manifest + undo: {outdir}")
    print(f"  undo with: {os.path.join(outdir, 'undo-restore.sh')}")
    print("\nRESTART CLAUDE DESKTOP — the sidebar is only read when an account initializes.")


if __name__ == "__main__":
    main()
