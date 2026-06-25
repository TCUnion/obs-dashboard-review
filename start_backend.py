"""
OBS Python script — auto-start the dashboard backend + frontend on OBS launch.

Install: OBS → Tools → Scripts → "+" → select this file.
Both servers start when OBS loads and are killed when OBS quits
(or when the script is unloaded / reloaded).

  Backend API : http://127.0.0.1:4000   (health: /api/health)
  Dashboard UI: http://localhost:5173   (open this in a browser)

Notes:
- OBS's embedded Python often has a minimal PATH, so npm/node are
  invoked by absolute path and PATH is augmented for child processes.
- Each server logs to its own file under its dir (set LOG_TO_FILE = False
  to silence). Dev servers (tsx watch / vite) are used by default; for
  production, build once and switch the CMDs to the start/preview scripts.
"""

import obspython as obs
import subprocess
import os
import signal
import time
import shutil

# --- config -----------------------------------------------------------------
ROOT = "/Users/samkhlin/Desktop/obs＿serveer"


def _resolve_npm():
    """Find npm. OBS embedded Python has a minimal PATH, and Apple Silicon Homebrew
    lives at /opt/homebrew (not the hardcoded Intel /usr/local). Probe both, then PATH."""
    for c in ("/opt/homebrew/bin/npm", "/usr/local/bin/npm"):
        if os.path.exists(c):
            return c
    return shutil.which("npm") or "/usr/local/bin/npm"


NPM = _resolve_npm()
NODE_BIN_DIR = os.path.dirname(NPM)
LOG_TO_FILE = True

# Each server: (label, working dir, command, log file, port)
SERVERS = [
    ("backend", os.path.join(ROOT, "backend"),
     [NPM, "run", "dev"],        # production: [NPM, "run", "start"] after `npm run build`
     os.path.join(ROOT, "backend", "backend.log"), 4000),
    ("frontend", os.path.join(ROOT, "frontend"),
     [NPM, "run", "dev"],        # production: [NPM, "run", "preview"] after `npm run build`
     os.path.join(ROOT, "frontend", "frontend.log"), 5173),
]
# ----------------------------------------------------------------------------

procs = []   # list of (popen, log_fh)


def _pidfile(label):
    return os.path.join(ROOT, f".start_{label}.pgid")


def _kill_pgid(pgid):
    """SIGTERM a process group, escalate to SIGKILL if it lingers."""
    try:
        os.killpg(pgid, signal.SIGTERM)
    except Exception:
        return
    for _ in range(30):  # up to ~3s
        try:
            os.killpg(pgid, 0)  # probe: raises when the group is gone
        except Exception:
            return
        time.sleep(0.1)
    try:
        os.killpg(pgid, signal.SIGKILL)
    except Exception:
        pass


def _free_port(port):
    """Kill the process group of whatever is LISTENing on `port` (macOS lsof)."""
    try:
        out = subprocess.run(
            ["lsof", "-nP", f"-iTCP:{port}", "-sTCP:LISTEN", "-t"],
            capture_output=True, text=True, timeout=5,
        ).stdout
    except Exception:
        return
    for tok in out.split():
        try:
            _kill_pgid(os.getpgid(int(tok)))
        except Exception:
            pass


def _reap_stale():
    """Clean up leftovers from a previous OBS session that crashed without
    script_unload: kill by recorded pgid, then by whoever still holds the port."""
    for label, _cwd, _cmd, _log, port in SERVERS:
        pf = _pidfile(label)
        try:
            with open(pf) as f:
                _kill_pgid(int(f.read().strip()))
        except Exception:
            pass
        try:
            os.remove(pf)
        except Exception:
            pass
        _free_port(port)


def _start():
    global procs
    if procs:
        return  # already running

    # A prior OBS crash skips script_unload, leaving detached npm/node trees that
    # still hold :4000/:5173. Reap them first or the new servers fail to bind.
    _reap_stale()

    env = {**os.environ, "PATH": NODE_BIN_DIR + ":" + os.environ.get("PATH", "")}

    for label, cwd, cmd, log_path, _port in SERVERS:
        # Per-server guard: a bad npm path or a missing dir must not abort the other
        # server's launch or crash script_load.
        log_fh = None
        try:
            if LOG_TO_FILE:
                log_fh = open(log_path, "a", buffering=1)
                stdout = stderr = log_fh
            else:
                stdout = stderr = subprocess.DEVNULL

            p = subprocess.Popen(
                cmd,
                cwd=cwd,
                env=env,
                stdout=stdout,
                stderr=stderr,
                preexec_fn=os.setsid,  # own process group → kill the whole tree on exit
            )
        except Exception as e:
            print(f"[start_backend] failed to start {label}: {e}", flush=True)
            if log_fh:
                try:
                    log_fh.close()
                except Exception:
                    pass
            continue

        procs.append((p, log_fh))
        # Record the process-group id so the next session can reap this tree even
        # if OBS dies without running _stop().
        try:
            with open(_pidfile(label), "w") as f:
                f.write(str(os.getpgid(p.pid)))
        except Exception:
            pass


def _stop():
    global procs
    # Phase 1: signal every group to terminate (non-blocking) — don't wait 5s per
    # server serially (that blocked the OBS main thread up to ~10s).
    live = []
    for p, log_fh in procs:
        if p and p.poll() is None:
            try:
                pgid = os.getpgid(p.pid)
                os.killpg(pgid, signal.SIGTERM)
                live.append((p, pgid))
            except Exception:
                pass

    # Phase 2: one shared ~3s grace window for all of them.
    deadline = time.time() + 3
    for p, _pgid in live:
        remaining = deadline - time.time()
        if remaining > 0:
            try:
                p.wait(timeout=remaining)
            except Exception:
                pass

    # Phase 3: SIGKILL stragglers and reap so no zombie lingers.
    for p, pgid in live:
        if p.poll() is None:
            try:
                os.killpg(pgid, signal.SIGKILL)
            except Exception:
                pass
            try:
                p.wait(timeout=1)
            except Exception:
                pass

    for _p, log_fh in procs:
        if log_fh:
            try:
                log_fh.close()
            except Exception:
                pass
    for label, _cwd, _cmd, _log, _port in SERVERS:
        try:
            os.remove(_pidfile(label))
        except Exception:
            pass
    procs = []


def script_load(settings):
    _start()


def script_unload():
    _stop()


def script_description():
    return ("Auto-start the OBS dashboard backend (:4000) and "
            "frontend UI (:5173) when OBS launches.")
