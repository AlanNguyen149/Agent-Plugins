#!/usr/bin/env python3
"""Free disk by deleting AI-agent session history that is no longer active.

Covers three tools on this machine:

  Claude Code / Claude Desktop
    transcripts : ~/.claude/projects/<encoded-cwd>/<cliSessionId>.jsonl (+ <id>/ dir)
    side data   : ~/.claude/file-history/<id>, ~/.claude/session-env/<id>, ~/.claude/todos/<id>*
    sidebar     : ~/.config/Claude/claude-code-sessions/<acct>/<org>/local_*.json
    "active"    = a sidebar entry with isArchived == false under ANY account/org,
                  or a transcript written in the last --keep-recent-min minutes
                  (protects running sessions the sidebar has not indexed yet).

  Codex
    threads     : ~/.codex/state_5.sqlite (table threads, column archived)
    rollouts    : ~/.codex/sessions/** (active), ~/.codex/archived_sessions/* (archived)
    "active"    = threads.archived == 0

  Antigravity
    ~/.gemini/antigravity-cli/{conversations,brain}, ~/.gemini/antigravity/{conversations,brain}
    no active/archived state exists, so it is only reported unless --antigravity.

Default is a DRY RUN. Nothing is deleted without --apply.
Never touches project memory dirs (~/.claude/projects/*/memory), settings, skills,
~/.claude/backups, or Codex's active ~/.codex/sessions.
"""
import argparse, datetime, glob, json, os, shutil, sqlite3, subprocess, sys, time

H = os.path.expanduser("~")
PROJ = f"{H}/.claude/projects"
SIDEBAR = f"{H}/.config/Claude/claude-code-sessions"
CODEX = f"{H}/.codex"
AG_DIRS = [f"{H}/.gemini/antigravity-cli", f"{H}/.gemini/antigravity"]
# A transcript no sidebar entry points at is kept this long after its last write, even
# with --keep-recent-min 0: a starting session writes it before its entry names it.
NEW_SESSION_GRACE_MIN = 10


def size(p):
    if os.path.islink(p) or os.path.isfile(p):
        try:
            return os.path.getsize(p)
        except OSError:
            return 0
    t = 0
    for r, _, fs in os.walk(p):
        for x in fs:
            try:
                t += os.path.getsize(os.path.join(r, x))
            except OSError:
                pass
    return t


def mb(b):
    return f"{b / 2**20:,.0f} MB"


class Remover:
    def __init__(self, apply):
        self.apply, self.freed = apply, 0

    def __call__(self, p):
        if not os.path.lexists(p):
            return
        # hard guard: never delete memory, skills or backups
        if any(s in p for s in ("/memory", "/skills/", "/.claude/backups")):
            raise SystemExit(f"refusing to delete protected path: {p}")
        self.freed += size(p)
        if not self.apply:
            return
        if os.path.isdir(p) and not os.path.islink(p):
            shutil.rmtree(p)
        else:
            os.remove(p)


# ---------------------------------------------------------------- Claude
def current_account(prefix=None):
    """Account dir (first path level under SIDEBAR) with the newest session activity."""
    best, best_t = None, -1
    for f in glob.glob(f"{SIDEBAR}/*/*/local_*.json"):
        acct = f.split(os.sep)[-3]
        if prefix and acct.startswith(prefix):
            return acct
        try:
            t = json.load(open(f)).get("lastActivityAt") or 0
        except Exception:
            continue
        if t > best_t:
            best, best_t = acct, t
    return best


_entry_cache = {}


def read_entry(f):
    """Sidebar entry as a dict, or None if the file is gone. The app may be rewriting it,
    so retry, then stop: guessing here could delete the transcript of a live session."""
    for _ in range(5):
        try:
            key = os.stat(f).st_mtime_ns
            if f not in _entry_cache or _entry_cache[f][0] != key:
                with open(f) as fh:
                    _entry_cache[f] = (key, json.load(fh))
            return _entry_cache[f][1]
        except FileNotFoundError:
            return None
        except (OSError, ValueError):
            time.sleep(0.2)
    sys.exit(f"cannot read sidebar entry, stopping: {f}")


def is_active(f, d, cur):
    """Not archived, in the account that counts (cur None = any account)."""
    return not d.get("isArchived") and (cur is None or f.split(os.sep)[-3] == cur)


def sidebar_state(cur):
    entries, keep, archived_cli, indexed = [], set(), set(), set()
    for f in glob.glob(f"{SIDEBAR}/*/*/local_*.json"):
        d = read_entry(f)
        if d is None:
            continue
        entries.append((f, d))
        cli = d.get("cliSessionId")
        if not cli:
            continue
        indexed.add(cli)
        if d.get("isArchived"):
            archived_cli.add(cli)
        elif is_active(f, d, cur):
            keep.add(cli)
    return entries, keep, archived_cli, indexed


def maybe_starting(cid, jl, indexed):
    """Written moments ago and unknown to the sidebar: probably a session starting now."""
    try:
        return (cid not in indexed
                and os.path.getmtime(jl) >= time.time() - NEW_SESSION_GRACE_MIN * 60)
    except FileNotFoundError:
        return False


def claude_plan(mode, keep_recent_min, scope="any", account=None):
    cur = current_account(account) if scope == "current" else None
    if scope == "current":
        if cur is None:
            sys.exit("no Claude account found in the sidebar index; refusing")
        print(f"[Claude]  active scope: current account only ({cur[:8]})")
    entries, keep, archived_cli, indexed = sidebar_state(cur)
    cutoff = time.time() - keep_recent_min * 60
    recent = set()
    victims = []
    for jl in glob.glob(f"{PROJ}/*/*.jsonl"):
        cid = os.path.basename(jl)[:-6]
        if cid in keep:
            continue
        if os.path.getmtime(jl) >= cutoff or maybe_starting(cid, jl, indexed):
            recent.add(cid)
            continue
        if mode == "archived" and cid not in archived_cli:
            continue
        victims.append((cid, jl))
    return entries, keep | recent, recent, victims, cur


def claude_apply(rm, entries, keep, victims, backup, apply, scope="any", cur=None):
    """Returns (sidebar entries removed, transcripts removed)."""
    done = []
    for cid, jl in victims:
        # sessions start while this runs, so look at the sidebar again before each delete
        _, live, _, indexed = sidebar_state(cur)
        if cid in live or maybe_starting(cid, jl, indexed):
            keep = keep | {cid}
            print(f"[Claude]  kept {cid}: became active during the run")
            continue
        done.append((cid, jl))
        base = jl[:-6]
        for p in (jl, base, base + ".desktop-released.json",
                  f"{H}/.claude/file-history/{cid}", f"{H}/.claude/session-env/{cid}"):
            rm(p)
        for p in glob.glob(f"{H}/.claude/todos/{cid}*"):
            rm(p)
    # release markers and dirs left behind by transcripts that no longer exist
    for pdir in glob.glob(f"{PROJ}/*/"):
        for m in glob.glob(pdir + "*.desktop-released.json"):
            if not os.path.exists(m.replace(".desktop-released.json", ".jsonl")):
                rm(m)
        if apply:
            try:
                if not os.listdir(pdir):
                    os.rmdir(pdir)
            except OSError:
                pass
    # archived sidebar entries whose transcript is now gone: back up, remove,
    # and leave a deleted_<uuid> tombstone exactly like the app does
    gone = {c for c, _ in done}
    keep = keep | sidebar_state(cur)[1]
    n = 0
    removed_ids = {}
    for f, _ in entries:
        d = read_entry(f)
        # an active entry has no cliSessionId until its session has started: not stale
        if d is None or is_active(f, d, cur):
            continue
        cli = d.get("cliSessionId")
        stale = (scope == "current" and cli not in keep) or (
            d.get("isArchived") and cli not in keep and (cli in gone or not cli or
                not glob.glob(f"{PROJ}/*/{cli}.jsonl")))
        if stale:
            n += 1
            if apply:
                os.makedirs(f"{backup}/sidebar-entries", exist_ok=True)
                shutil.copy2(f, f"{backup}/sidebar-entries/"
                                f"{f.split(os.sep)[-3][:8]}_{os.path.basename(f)}")
                os.remove(f)
                tomb = os.path.join(os.path.dirname(f), "deleted_" + d["sessionId"][6:])
                open(tomb, "w").write(str(int(time.time() * 1000)))
                removed_ids.setdefault(os.path.dirname(f), set()).add(d["sessionId"])
    # drop removed ids from each archived-sessions.idx so they cannot be re-listed
    if apply:
        for dpath, ids in removed_ids.items():
            ix = os.path.join(dpath, "archived-sessions.idx")
            try:
                j = json.load(open(ix))
                j["archived"] = [x for x in j.get("archived", []) if x not in ids]
                json.dump(j, open(ix, "w"))
            except Exception:
                pass
    return n, done


# ---------------------------------------------------------------- Codex
def codex_running():
    try:
        out = subprocess.run(["pgrep", "-af", "codex"], capture_output=True, text=True).stdout
    except FileNotFoundError:
        return []
    return [l for l in out.splitlines()
            if "update-manager" not in l and "pgrep" not in l and "clean_sessions" not in l]


def codex_dbs():
    return sorted(glob.glob(f"{CODEX}/state_*.sqlite"))


def codex_plan():
    plan = []
    for db in codex_dbs():
        c = sqlite3.connect(db)
        try:
            rows = c.execute("select id, rollout_path from threads where archived=1").fetchall()
            active = c.execute("select count(*) from threads where archived=0").fetchone()[0]
        except sqlite3.Error:
            c.close()
            continue
        c.close()
        plan.append((db, rows, active))
    return plan


def codex_apply(rm, plan, backup, apply):
    for db, rows, _ in plan:
        for _, p in rows:
            if p and p.startswith(f"{CODEX}/archived_sessions/"):
                rm(p)
        if not apply or not rows:
            continue
        os.makedirs(f"{backup}/codex", exist_ok=True)
        shutil.copy2(db, f"{backup}/codex/{os.path.basename(db)}")
        ids = [r[0] for r in rows]
        c = sqlite3.connect(db)
        tables = {r[0] for r in c.execute("select name from sqlite_master where type='table'")}
        for i in range(0, len(ids), 400):
            chunk = ids[i:i + 400]
            q = ",".join("?" * len(chunk))
            if "thread_spawn_edges" in tables:
                c.execute(f"delete from thread_spawn_edges where parent_thread_id in ({q}) "
                          f"or child_thread_id in ({q})", chunk + chunk)
            for t in ("thread_dynamic_tools", "thread_attachments", "thread_read_receipts"):
                if t in tables:
                    c.execute(f"delete from {t} where thread_id in ({q})", chunk)
            c.execute(f"delete from threads where id in ({q})", chunk)
        c.commit()
        c.execute("vacuum")
        c.close()
    # anything else left in archived_sessions has no live thread pointing at it
    for p in glob.glob(f"{CODEX}/archived_sessions/*"):
        rm(p)


# ---------------------------------------------------------------- Antigravity
def ag_targets():
    out = []
    for d in AG_DIRS:
        for sub in ("conversations", "brain"):
            out += glob.glob(f"{d}/{sub}/*")
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--apply", action="store_true", help="actually delete (default: dry run)")
    ap.add_argument("--claude", choices=["inactive", "archived", "none"], default="inactive",
                    help="inactive: every transcript without an active sidebar entry (default); "
                         "archived: only transcripts whose sidebar entry is archived; none: skip")
    ap.add_argument("--no-codex", action="store_true", help="skip Codex")
    ap.add_argument("--antigravity", action="store_true",
                    help="also delete ALL Antigravity conversations (it has no active state)")
    ap.add_argument("--keep-recent-min", type=int, default=60, metavar="N",
                    help="never delete a Claude transcript written in the last N minutes (60)")
    ap.add_argument("--force", action="store_true", help="run Codex cleanup even if Codex is running")
    ap.add_argument("--scope", choices=["any", "current"], default="any",
                    help="any: active under ANY account keeps a session (old behaviour); "
                         "current: only active in the current account counts, entries and "
                         "transcripts that are active only in old accounts are deleted too")
    ap.add_argument("--account", metavar="PREFIX",
                    help="with --scope current: account dir prefix (default: newest activity)")
    ap.add_argument("--list", action="store_true", help="list every Claude transcript to delete")
    ap.add_argument("--sidebar-only", action="store_true",
                    help="keep EXACTLY the current account's active sidebar sessions: implies "
                         "--scope current --keep-recent-min 0 (transcripts not in the sidebar "
                         f"are deleted too, unless written in the last {NEW_SESSION_GRACE_MIN} min)")
    a = ap.parse_args()
    if a.sidebar_only:
        a.scope, a.keep_recent_min = "current", 0

    stamp = datetime.datetime.now().strftime("%Y-%m-%d-%H%M%S")
    backup = f"{H}/.claude/backups/session-purge-{stamp}"
    rm = Remover(a.apply)
    print("MODE:", "APPLY" if a.apply else "DRY RUN (nothing is deleted)", "\n")

    # Claude
    if a.claude != "none":
        entries, keep, recent, victims, cur = claude_plan(a.claude, a.keep_recent_min, a.scope, a.account)
        if not keep:
            sys.exit("no active Claude session found; refusing (would delete everything)")
        keep_sz = sum(size(j) + size(j[:-6]) for j in glob.glob(f"{PROJ}/*/*.jsonl")
                      if os.path.basename(j)[:-6] in keep)
        if a.list:
            for cid, jl in sorted(victims, key=lambda v: os.path.getmtime(v[1])):
                when = datetime.datetime.fromtimestamp(os.path.getmtime(jl)).strftime("%Y-%m-%d")
                print(f"   {when}  {cid}  {os.path.basename(os.path.dirname(jl))}")
        before = rm.freed
        n_side, done = claude_apply(rm, entries, keep, victims, backup, a.apply, a.scope, cur)
        print(f"[Claude]  delete {len(done)} transcripts ({mb(rm.freed - before)}), "
              f"keep {len(keep)} ({mb(keep_sz)}; {len(recent)} kept as recently written), "
              f"remove {n_side} sidebar entries")
    # Codex
    if not a.no_codex:
        running = codex_running()
        if running and not a.force:
            print("[Codex]   SKIPPED: Codex is running, quit it or pass --force:")
            for l in running:
                print("   ", l)
        else:
            plan = codex_plan()
            before = rm.freed
            codex_apply(rm, plan, backup, a.apply)
            n_arch = sum(len(r) for _, r, _ in plan)
            n_act = sum(x for _, _, x in plan)
            print(f"[Codex]   delete {n_arch} archived threads ({mb(rm.freed - before)}), "
                  f"keep {n_act} active ({mb(size(CODEX + '/sessions'))})")
    # Antigravity
    tg = ag_targets()
    if a.antigravity:
        before = rm.freed
        for p in tg:
            rm(p)
        print(f"[Antigravity] delete {len(tg)} items ({mb(rm.freed - before)})")
    else:
        print(f"[Antigravity] report only: {len(tg)} items ({mb(sum(size(p) for p in tg))}); "
              f"pass --antigravity to delete")

    print(f"\n{'freed' if a.apply else 'would free'}: {mb(rm.freed)}")
    if a.apply and os.path.isdir(backup):
        print(f"metadata backup (sidebar entries, Codex DB): {backup}")
    if a.apply:
        print("restart Claude Desktop so the sidebar reloads")


if __name__ == "__main__":
    main()
