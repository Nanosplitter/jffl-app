"""Start JAI on a host that runs one Python file.

PebbleHost runs this file with whatever Python it has. The file downloads uv,
and uv provides Python 3.13 plus the packages in pyproject.toml. uv also
reinstalls those packages after a push to main. Node is installed separately
because chart pictures are drawn by the archive script.
"""

from __future__ import annotations

import os
import platform
import shutil
import stat
import subprocess
import sys
import tarfile
import threading
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ORIGIN = "https://github.com/Nanosplitter/jffl-app.git"
UV_VERSION = "0.13.10"
UV_BIN = ROOT / ".cache" / "uv" / "uv"
NODE_VERSION = "22.21.0"
CHART_PACKAGES = ("echarts@5.6.0", "sharp@0.35.5")
NODE_HOME = ROOT / ".cache" / "node"
STAMP = ROOT / "node_modules" / ".jai-chart-stamp"
PULL_EVERY_SECONDS = 90


def extract_tar(archive, dest):
    with tarfile.open(archive) as packed:
        if sys.version_info >= (3, 12):
            packed.extractall(dest, filter="data")
        else:
            packed.extractall(dest)


def uv_release():
    machine = platform.machine().lower()
    if machine in {"aarch64", "arm64"}:
        arch = "aarch64"
    elif machine in {"x86_64", "amd64"}:
        arch = "x86_64"
    else:
        raise SystemExit("No uv build for this machine ({0}).".format(machine))
    system = platform.system().lower()
    if system == "linux":
        triple = "{0}-unknown-linux-gnu".format(arch)
    elif system == "darwin":
        triple = "{0}-apple-darwin".format(arch)
    else:
        raise SystemExit("No uv build for this system ({0}).".format(system))
    name = "uv-{0}".format(triple)
    url = "https://github.com/astral-sh/uv/releases/download/{0}/{1}.tar.gz".format(UV_VERSION, name)
    return name, url


def ensure_uv():
    if UV_BIN.is_file():
        return UV_BIN
    name, url = uv_release()
    UV_BIN.parent.mkdir(parents=True, exist_ok=True)
    archive = UV_BIN.parent / (name + ".tar.gz")
    print("Installing uv {0}".format(UV_VERSION), flush=True)
    urllib.request.urlretrieve(url, archive)
    extract_tar(archive, UV_BIN.parent)
    extracted = UV_BIN.parent / name / "uv"
    if not extracted.is_file():
        raise SystemExit("uv did not extract a binary.")
    extracted.replace(UV_BIN)
    UV_BIN.chmod(UV_BIN.stat().st_mode | stat.S_IEXEC)
    archive.unlink()
    shutil.rmtree(UV_BIN.parent / name, ignore_errors=True)
    return UV_BIN


def relaunch():
    os.chdir(ROOT)
    uv = str(ensure_uv())
    env = os.environ.copy()
    env["JAI_READY"] = "1"
    env["UV_CACHE_DIR"] = str(ROOT / ".cache" / "uv-cache")
    env["UV_PYTHON_INSTALL_DIR"] = str(ROOT / ".cache" / "python")
    os.execve(uv, [uv, "run", "--frozen", "--python", "3.13", "python", str(ROOT / "bot.py")], env)


def node_major(binary):
    completed = subprocess.run(
        [str(binary), "-p", "process.versions.node"],
        capture_output=True,
        text=True,
        check=False,
    )
    major = completed.stdout.strip().split(".")[0]
    return int(major) if completed.returncode == 0 and major.isdigit() else 0


def node_binary():
    bundled = NODE_HOME / "bin" / "node"
    if bundled.is_file() and node_major(bundled) >= 22:
        return bundled
    found = shutil.which("node")
    if found and node_major(found) >= 22:
        return Path(found)
    return None


def ensure_node():
    binary = node_binary()
    if binary is not None:
        os.environ["PATH"] = str(binary.parent) + os.pathsep + os.environ.get("PATH", "")
        return
    machine = platform.machine().lower()
    arch = "arm64" if machine in {"aarch64", "arm64"} else "x64"
    name = "node-v{0}-linux-{1}".format(NODE_VERSION, arch)
    url = "https://nodejs.org/dist/v{0}/{1}.tar.gz".format(NODE_VERSION, name)
    NODE_HOME.parent.mkdir(parents=True, exist_ok=True)
    archive = NODE_HOME.parent / (name + ".tar.gz")
    print("Installing Node.js {0}".format(NODE_VERSION), flush=True)
    urllib.request.urlretrieve(url, archive)
    extract_tar(archive, NODE_HOME.parent)
    extracted = NODE_HOME.parent / name
    if NODE_HOME.exists():
        shutil.rmtree(NODE_HOME)
    extracted.rename(NODE_HOME)
    archive.unlink()
    os.environ["PATH"] = str(NODE_HOME / "bin") + os.pathsep + os.environ.get("PATH", "")


def ensure_charts():
    wanted = "node{0} {1}".format(NODE_VERSION, " ".join(CHART_PACKAGES))
    if STAMP.is_file() and STAMP.read_text().strip() == wanted and (ROOT / "node_modules" / "sharp").exists():
        return
    print("Installing chart libraries", flush=True)
    subprocess.check_call(
        ["npm", "install", "--no-save", "--no-package-lock", "--no-audit", "--no-fund", *CHART_PACKAGES],
        cwd=ROOT,
    )
    STAMP.parent.mkdir(parents=True, exist_ok=True)
    STAMP.write_text(wanted + "\n")


def git(*args):
    return subprocess.run(
        ["git", "-c", "safe.directory=*", *args],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )


def ensure_origin():
    if shutil.which("git") is None or not (ROOT / ".git").is_dir():
        return False
    remotes = git("remote").stdout.split()
    if "origin" not in remotes:
        added = git("remote", "add", "origin", ORIGIN)
        if added.returncode != 0:
            print("Git remote was not added", flush=True)
            return False
    return True


def watch_for_pushes():
    if not ensure_origin():
        return
    while True:
        time.sleep(PULL_EVERY_SECONDS)
        fetched = git("fetch", "--quiet", "origin", "main")
        if fetched.returncode != 0:
            print("Git fetch skipped", flush=True)
            continue
        local = git("rev-parse", "HEAD")
        remote = git("rev-parse", "origin/main")
        if local.returncode != 0 or remote.returncode != 0:
            continue
        if local.stdout.strip() == remote.stdout.strip():
            continue
        pulled = git("pull", "--ff-only", "origin", "main")
        if pulled.returncode != 0:
            print("Git pull skipped", flush=True)
            continue
        print("Restarting for the latest main", flush=True)
        relaunch()


def run_bot():
    os.chdir(ROOT)
    ensure_node()
    ensure_charts()
    threading.Thread(target=watch_for_pushes, name="git-watch", daemon=True).start()
    import runpy
    runpy.run_module("discord_bot.live", run_name="__main__")


def main():
    if os.environ.get("JAI_READY") == "1":
        run_bot()
        return
    relaunch()


if __name__ == "__main__":
    main()
