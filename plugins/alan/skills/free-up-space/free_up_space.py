#!/usr/bin/env python3
"""free_up_space.py - scan and clean regenerable disk space for the free-up-space skill.

  scan   [--json]                 print the catalog with real sizes (read-only)
  clean  ID [ID ...] [options]    delete the chosen items, report disk before/after

Safety rules baked in:
  * only paths declared in CATALOG (plus discovered node_modules/.next) are ever removed
  * every path is resolved and must stay under $HOME and never be $HOME itself
  * symlinks are unlinked, never followed
  * trash needs --yes-trash (the skill must list its contents first)
  * docker needs Docker Desktop to be stopped
  * du and rm run under ionice/nice so the desktop stays responsive
"""
import argparse, glob, json, os, shutil, subprocess, sys, time

HOME = os.path.realpath(os.path.expanduser("~"))
GB = 1024 ** 3
RECENT_DAYS = 3
SCAN_ROOTS = ["ME", "WORK", "Documents", "Desktop", "Projects", "code"]
LOCKFILES = ("pnpm-lock.yaml", "package-lock.json", "yarn.lock", "bun.lock", "bun.lockb")

# group A: pure caches, always regenerated. group B: regenerable but costs time or a download.
# mode "tree" deletes the path itself, "contents" empties it and keeps the folder.
CATALOG = [
    dict(id="chrome-cache", group="A", name="Cache Google Chrome", paths=[".cache/google-chrome"],
         desc="Only the HTTP cache. Logins and cookies live in ~/.config/google-chrome and are never touched.", proc="chrome"),
    dict(id="pnpm-store", group="A", name="pnpm store", paths=[".local/share/pnpm/store"],
         desc="Next pnpm install downloads packages again."),
    dict(id="npm-cache", group="A", name="npm cache", paths=[".npm/_cacache"], desc="Re-created by npm."),
    dict(id="bun-cache", group="A", name="bun install cache", paths=[".bun/install/cache"], desc="Re-created by bun."),
    dict(id="nvidia-cache", group="A", name="NVIDIA shader cache", paths=[".cache/nvidia"],
         desc="First launch of a 3D app is a little slower."),
    dict(id="playwright", group="A", name="Playwright browsers", paths=[".cache/ms-playwright"],
         desc="Re-download with playwright install."),
    dict(id="codex-installers", group="A", name="Codex installer downloads",
         paths=[".cache/codex-update-manager/downloads", "codex-desktop-linux/Codex.dmg"],
         desc="Downloaded .dmg files. NOT the whole codex-update-manager folder: its workspaces/ is live data."),
    dict(id="small-caches", group="A", name="Small caches (hyperframes, blender, tracker3)",
         paths=[".cache/hyperframes", ".cache/blender", ".cache/tracker3"], desc="Re-created on demand."),
    dict(id="claude-cache", group="A", name="Claude Desktop cache and logs", mode="contents",
         paths=[".config/Claude/Cache", ".config/Claude/Code Cache", ".config/Claude/logs"],
         desc="Empties the folders, keeps them. Best done last because the app is running.", proc="claude-desktop"),
    dict(id="journal", group="A", name="systemd journal", special="journal",
         desc="Vacuum to 200M with sudo -n journalctl. Needs passwordless sudo."),
    dict(id="trash", group="A", name="Trash", special="trash",
         desc="Permanent. List the contents to the owner first, then clean with --yes-trash."),
    dict(id="codex-runtimes", group="B", name="Codex runtimes", paths=[".cache/codex-runtimes"], desc="Downloaded again."),
    dict(id="huggingface", group="B", name="Hugging Face models", paths=[".cache/huggingface"],
         desc="Models are downloaded again. May be used by video or audio projects."),
    dict(id="whisper", group="B", name="Whisper models (.pt)", paths=[".cache/whisper"],
         desc="Downloaded again. The owner may want to keep one model."),
    dict(id="claude-vm", group="B", name="Claude Desktop VM bundle", paths=[".config/Claude/vm_bundles"],
         desc="App downloads about 1.4G again when a VM mode is used. Best with the app closed.", proc="claude-desktop"),
    dict(id="docker", group="B", name="Docker Desktop disk image", special="docker",
         desc="DELETES every image, container and volume (databases in volumes too). Docker Desktop must be stopped."),
    dict(id="node-modules", group="B", name="node_modules and .next of projects", special="nodemods",
         desc="Only where a lockfile exists in the project, so install brings them back."),
]


def under_home(path):
    rp = os.path.realpath(path)
    return rp.startswith(HOME + os.sep) and rp != HOME


def du_bytes(path):
    """Real disk usage in bytes (counts sparse files by allocated blocks)."""
    if os.path.islink(path):
        return 0
    if os.path.isfile(path):
        return os.stat(path).st_blocks * 512
    if not os.path.isdir(path):
        return 0
    cmd = ["du", "-skx", "--", path]
    if shutil.which("ionice"):
        cmd = ["ionice", "-c3"] + cmd
    try:
        out = subprocess.run(["nice", "-n", "10"] + cmd, capture_output=True, text=True, timeout=300).stdout
        return int(out.split()[0]) * 1024
    except Exception:
        return 0


def running(proc):
    if not proc:
        return False
    return subprocess.run(["pgrep", "-f", proc], capture_output=True).returncode == 0


def abs_paths(item):
    return [os.path.join(HOME, p) for p in item.get("paths", [])]


def find_nodemods():
    """node_modules / .next dirs whose project (or a parent workspace) has a lockfile."""
    found = []
    for r in SCAN_ROOTS:
        root = os.path.join(HOME, r)
        if not os.path.isdir(root):
            continue
        for dp, dns, _ in os.walk(root):
            if dp[len(root):].count(os.sep) > 7:
                dns[:] = []
                continue
            keep = []
            for d in dns:
                full = os.path.join(dp, d)
                if d == ".git":
                    continue
                if d in ("node_modules", ".next"):
                    cur, ok = dp, False
                    while cur.startswith(root):
                        if d == ".next" and os.path.isfile(os.path.join(cur, "package.json")):
                            ok = True
                        if any(os.path.isfile(os.path.join(cur, lf)) for lf in LOCKFILES):
                            ok = True
                        if ok:
                            break
                        cur = os.path.dirname(cur)
                    if ok and not os.path.islink(full):
                        found.append(full)
                    continue
                keep.append(d)
            dns[:] = keep
    return sorted(found)


def docker_images():
    return glob.glob(os.path.join(HOME, ".docker/desktop/vms/*/data/Docker.raw"))


def trash_info():
    tdir = os.path.join(HOME, ".local/share/Trash/files")
    if not os.path.isdir(tdir):
        return dict(count=0, recent=[], sensitive=[])
    names = os.listdir(tdir)
    cutoff = time.time() - RECENT_DAYS * 86400
    recent, sensitive = [], []
    for n in names:
        p = os.path.join(tdir, n)
        try:
            if os.lstat(p).st_mtime >= cutoff:
                recent.append(n)
        except OSError:
            pass
        if n.startswith(".env") or any(k in n.lower() for k in ("secret", "token", "credential", "id_rsa", ".pem", ".key")):
            sensitive.append(n)
    return dict(count=len(names), recent=sorted(recent)[:20], sensitive=sensitive)


def item_size(item):
    sp = item.get("special")
    if sp == "journal":
        try:
            out = subprocess.run(["journalctl", "--disk-usage"], capture_output=True, text=True).stdout
            num = out.split("take up")[1].split()[0]
            unit = num[-1]
            val = float(num[:-1])
            return int(val * {"K": 1024, "M": 1024**2, "G": GB}.get(unit, 1)) - 200 * 1024**2
        except Exception:
            return 0
    if sp == "trash":
        return du_bytes(os.path.join(HOME, ".local/share/Trash"))
    if sp == "docker":
        return sum(du_bytes(p) for p in docker_images())
    if sp == "nodemods":
        return sum(du_bytes(p) for p in find_nodemods())
    return sum(du_bytes(p) for p in abs_paths(item))


def cmd_scan(args):
    disk = shutil.disk_usage("/")
    items = []
    for it in CATALOG:
        size = max(item_size(it), 0)
        d = dict(id=it["id"], group=it["group"], name=it["name"], desc=it["desc"], size_gb=round(size / GB, 2))
        if it.get("proc") and running(it["proc"]):
            d["warn"] = "app is running: " + it["proc"]
        if it["id"] == "docker" and (running("com.docker") or running("Docker Desktop")):
            d["warn"] = "Docker Desktop is running"
        if it["id"] == "trash":
            d["trash"] = trash_info()
        if it["id"] == "node-modules":
            d["paths"] = [p.replace(HOME, "~") for p in find_nodemods()]
        d["present"] = size > 0
        items.append(d)
    out = dict(disk=dict(size_gb=round(disk.total / GB, 1), used_gb=round(disk.used / GB, 1),
                         free_gb=round(disk.free / GB, 1), pct=round(100 * disk.used / disk.total)),
               items=[i for i in items if i["present"] or i["id"] in ("trash",)])
    if args.json:
        print(json.dumps(out, indent=2))
    else:
        print("disk /: %(used_gb)sG used of %(size_gb)sG, %(free_gb)sG free (%(pct)s%%)" % out["disk"])
        for i in out["items"]:
            print("%s  %-16s %6.2fG  %s%s" % (i["group"], i["id"], i["size_gb"], i["name"], "   [" + i["warn"] + "]" if "warn" in i else ""))


def rm_path(path, dry):
    if not under_home(path):
        print("REFUSED (outside home):", path)
        return 0
    if not os.path.lexists(path):
        return 0
    size = du_bytes(path)
    if dry:
        print("  dry-run would remove", path.replace(HOME, "~"), "%.2fG" % (size / GB))
        return size
    if os.path.islink(path) or os.path.isfile(path):
        os.unlink(path)
    else:
        subprocess.run(["nice", "-n", "10", "ionice", "-c3", "rm", "-rf", "--", path] if shutil.which("ionice")
                       else ["nice", "-n", "10", "rm", "-rf", "--", path])
    print("  removed", path.replace(HOME, "~"), "%.2fG" % (size / GB))
    return size


def empty_dir(path, dry):
    if not os.path.isdir(path):
        return 0
    total = 0
    for n in os.listdir(path):
        total += rm_path(os.path.join(path, n), dry)
    return total


def clean_item(it, args):
    sp = it.get("special")
    if sp == "journal":
        if args.dry_run:
            print("  dry-run would run: sudo -n journalctl --vacuum-size=200M")
            return
        r = subprocess.run(["sudo", "-n", "journalctl", "--vacuum-size=200M"], capture_output=True, text=True)
        print("  " + (r.stdout.strip().splitlines() or [r.stderr.strip()])[0])
        return
    if sp == "trash":
        if not args.yes_trash:
            print("  SKIPPED trash: list its contents to the owner, then rerun with --yes-trash")
            return
        t = os.path.join(HOME, ".local/share/Trash")
        for sub in ("files", "info"):
            empty_dir(os.path.join(t, sub), args.dry_run)
        return
    if sp == "docker":
        if running("com.docker") or running("Docker Desktop"):
            print("  SKIPPED docker: Docker Desktop is running, stop it first")
            return
        for p in docker_images():
            rm_path(p, args.dry_run)
        return
    if sp == "nodemods":
        for p in find_nodemods():
            rm_path(p, args.dry_run)
        return
    if it.get("proc") and running(it["proc"]):
        print("  note: %s is running, cache may be partly rewritten" % it["proc"])
    for p in abs_paths(it):
        (empty_dir if it.get("mode") == "contents" else rm_path)(p, args.dry_run)


def cmd_clean(args):
    by_id = {i["id"]: i for i in CATALOG}
    bad = [i for i in args.ids if i not in by_id]
    if bad:
        sys.exit("unknown id(s): %s\nvalid: %s" % (", ".join(bad), ", ".join(by_id)))
    before = shutil.disk_usage("/")
    # safest first, claude-cache last because the app is running
    order = sorted(args.ids, key=lambda i: (by_id[i]["group"], i == "claude-cache", i == "trash"))
    for i in order:
        print("[%s] %s" % (i, by_id[i]["name"]))
        clean_item(by_id[i], args)
    after = shutil.disk_usage("/")
    print("\nbefore: %.1fG used, %.1fG free" % (before.used / GB, before.free / GB))
    print("after : %.1fG used, %.1fG free (+%.1fG)" % (after.used / GB, after.free / GB, (after.free - before.free) / GB))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("scan")
    s.add_argument("--json", action="store_true")
    c = sub.add_parser("clean")
    c.add_argument("ids", nargs="+")
    c.add_argument("--dry-run", action="store_true")
    c.add_argument("--yes-trash", action="store_true")
    args = ap.parse_args()
    {"scan": cmd_scan, "clean": cmd_clean}[args.cmd](args)


if __name__ == "__main__":
    main()
