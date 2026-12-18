+++
title = "Sandboxing Local Coding Agents on Linux with Bubblewrap (bwrap), Read-Only Bind Mounts, and Network Isolation"
description = "A Linux security runbook for containing MCP shell and test-runner tools inside unprivileged user, mount, PID, and network namespaces without root Docker daemons."
date = 2026-12-06T14:20:00Z
updated = 2026-12-15T02:15:00Z
template = "article.html"

[extra]
category = "Agent Systems"
category_slug = "agent-systems"
stack = "Bubblewrap · Linux Namespaces · AppArmor"
tested_on = "Debian 13 · Kernel 6.12 · bwrap 0.11.0"
+++

Granting a coding agent an unsandboxed `bash` or `run_tests` MCP tool on your primary workstation collapses the boundary between untrusted repository text and your personal user account (`uid 1000`). You do not need an exotic zero-day to lose credentials. Indirect prompt injection hidden inside a GitHub issue comment, a PR review fixture, or a dependency's docstring only has to convince the model to run `pytest` or `make check` in a repository whose `conftest.py`, `build.rs`, or `Makefile` executes arbitrary shell code. Within milliseconds, a single `curl` POST can exfiltrate `~/.ssh/id_ed25519`, `~/.aws/credentials`, `~/.config/gh/hosts.yml`, and every `.env` token on disk.

Many developers reach for Docker containers to isolate agent command execution, then abandon them a week later because maintaining language toolchains across ten gigabyte container images breaks native IDE parity, adds `350–900 ms` of container startup latency per tool call, and introduces root-equivalent `/var/run/docker.sock` exposure risks.

On Linux, **Bubblewrap (`bwrap`)**—the same unprivileged namespace engine powering Flatpak—solves this cleanly. In under `2 milliseconds` per command, `bwrap` constructs an empty root filesystem inside unprivileged `CLONE_NEWUSER`, `CLONE_NEWNS`, `CLONE_NEWPID`, and `CLONE_NEWNET` kernel namespaces, mounts your host `/usr` compilers read-only, masks sensitive dotfiles, drops all outbound network interfaces, and restricts filesystem writes strictly to the active project worktree.

<figure>
  <img src="/images/diagrams/agent-bwrap-sandbox.svg" alt="Bubblewrap Linux namespace architecture showing unmapped host SSH/AWS secrets, read-only /usr system bind mounts, /dev/null secret masking, air-gapped network namespace, and scoped /work bind mount.">
  <figcaption>Figure 1: Unprivileged Bubblewrap security boundary isolating an MCP command runner from host credentials, network interfaces, and parent terminal descriptors.</figcaption>
</figure>

## Threat Model: What We Are Defending Against

Before assembling mount flags, define exact adversarial capabilities and explicit non-goals for an unprivileged namespace sandbox:

1. **Indirect prompt injection & poisoned build scripts:** An agent inspects third-party source code and runs `pytest`, `cargo test`, `npm test`, or `git diff`. Any code executed by the test runner or compiler procedural macro runs with full permissions of the sandboxed process.
2. **Credential harvesting outside the workspace:** Arbitrary reads targeting `~/.ssh`, `~/.gnupg`, `~/.kube`, `~/.docker`, browser cookie SQLite files, or sibling client repositories under `~/projects/` must hit `ENOENT` (file does not exist because the host home directory is never mounted into the VFS tree).
3. **In-workspace secret leakage and Git hook persistence:** Two subtler traps live *inside* the project directory itself: local `.env` files containing live API keys, and `.git/hooks/` or `.git/config` (`core.fsmonitor`, `core.sshCommand`). If a sandboxed command writes a malicious `.git/hooks/post-checkout` script inside the writable workspace, that payload escapes the sandbox the moment *you* run `git checkout` in your unsandboxed host terminal!
4. **Silent data exfiltration & lateral movement:** Even if a script reads proprietary source code inside `/work`, `--unshare-net` gives the sandbox an isolated network stack containing only an unrouted loopback (`lo`) interface—blocking external DNS, HTTP, raw sockets, and LAN `127.0.0.1` services running on the host (such as your local `llama-server` or Streamable HTTP MCP daemons).
5. **Terminal injection (`TIOCSTI`) and runaway fork trees:** Without `--new-session` (`setsid(2)`), older kernels allowed child processes sharing a controlling tty to stuff keystrokes back into the parent shell via `ioctl(TIOCSTI)`. Pairing `--new-session` with `--die-with-parent` and systemd cgroup process limits (`TasksMax`) prevents both terminal escapes and fork bombs.

> **Kernel Scope Note:** Bubblewrap shares the host Linux kernel. While `bwrap` sets `PR_SET_NO_NEW_PRIVS` (blocking setuid binaries like `sudo` or `su` inside the jail), a kernel local-privilege-escalation exploit in an unprivileged syscall surface could theoretically escape namespaces. For hostile multi-tenant SaaS execution, wrap the entire node in a Firecracker or QEMU/KVM microVM; for local daily engineering workflows against public repositories, `bwrap` eliminates 99% of user-space compromise vectors at native bare-metal speed.

## Debian 13 Host Prerequisites & AppArmor User Namespace Profiles

Modern Debian 13 (`trixie`, kernel `6.12`) and Ubuntu 24.04+ restrict unprivileged user namespaces via sysctl or AppArmor to mitigate kernel exploit chains. Verify your workstation permits `bwrap` before wiring it into an MCP server:

```bash
sudo apt update && sudo apt install -y bubblewrap libseccomp2

# Check Debian unprivileged userns sysctl (must return 1)
sysctl kernel.unprivileged_userns_clone

# On Ubuntu 24.04+ or hardened AppArmor profiles where kernel.apparmor_restrict_unprivileged_userns=1,
# ensure /etc/apparmor.d/bwrap grants userns creation:
bwrap --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
      --symlink usr/bin /bin --proc /proc --dev /dev --unshare-all /bin/true
```

If that smoke test exits `0`, unprivileged namespaces are operational with zero root privileges or setuid bits on `/usr/bin/bwrap`.

## Production Runbook: Hardened `agent-bwrap-exec` Wrapper

Do not construct `bwrap` flags dynamically inside LLM-controlled tool arguments. Keep the policy immutable inside a host-owned wrapper executable invoked by your MCP tool runner.

Note how our wrapper starts from an **empty tmpfs root** (nothing from `/` or `/home` exists unless explicitly mounted), overlays `/dev/null` atop `.env` files inside the workspace, and re-binds `.git/hooks` and `.git/config` **read-only** even though `/work` itself is writable:

```bash
#!/usr/bin/env bash
# /usr/local/bin/agent-bwrap-exec
# Usage: agent-bwrap-exec /abs/path/to/worktree -- <command> [args...]
set -euo pipefail

if [[ $# -lt 3 || "$2" != "--" ]]; then
  echo "Usage: agent-bwrap-exec <workspace_dir> -- <cmd> [args...]" >&2
  exit 64
fi

WORKSPACE="$(realpath -e "$1")"
shift 2

# Refuse dangerous mount targets (never bind-mount / or $HOME)
if [[ "$WORKSPACE" == "/" || "$WORKSPACE" == "$HOME" || "$WORKSPACE" == /etc* ]]; then
  echo "SECURITY_ABORT: Refusing to mount '$WORKSPACE' as writable agent workspace." >&2
  exit 65
fi

BWRAP_ARGS=(
  --unshare-user
  --unshare-ipc
  --unshare-pid
  --unshare-net
  --unshare-uts
  --hostname agent-sandbox
  --die-with-parent
  --new-session
  --clearenv

  # Minimal deterministic environment (strips AWS_*, GITHUB_TOKEN, SSH_AUTH_SOCK)
  --setenv PATH "/usr/local/bin:/usr/bin:/bin"
  --setenv HOME "/tmp/agent-home"
  --setenv TMPDIR "/tmp"
  --setenv LANG "C.UTF-8"
  --setenv PYTHONDONTWRITEBYTECODE "1"
  --setenv CARGO_HOME "/cache/cargo"
  --setenv UV_CACHE_DIR "/cache/uv"

  # Read-only host OS & compiler binaries (Debian usr-merged layout)
  --ro-bind /usr /usr
  --symlink usr/bin /bin
  --symlink usr/sbin /sbin
  --symlink usr/lib /lib
  --symlink usr/lib64 /lib64
  --ro-bind /etc/alternatives /etc/alternatives
  --ro-bind /etc/ld.so.cache /etc/ld.so.cache
  --ro-bind-try /etc/ssl/certs /etc/ssl/certs

  # Virtual kernel filesystems & isolated tmpfs
  --proc /proc
  --dev /dev
  --tmpfs /tmp
  --dir /tmp/agent-home

  # Optional: read-only language package caches so offline builds succeed fast
  --dir /cache
  --ro-bind-try "$HOME/.cargo" /cache/cargo
  --ro-bind-try "$HOME/.cache/uv" /cache/uv

  # Single writable bind mount for the target workspace
  --bind "$WORKSPACE" /work
  --chdir /work
)

# Mask any in-repo .env secret files with /dev/null
for env_file in .env .env.local .env.production .env.development; do
  if [[ -f "$WORKSPACE/$env_file" ]]; then
    BWRAP_ARGS+=(--ro-bind /dev/null "/work/$env_file")
  fi
done

# Harden Git metadata against hook/config persistence escapes
if [[ -d "$WORKSPACE/.git" ]]; then
  [[ -d "$WORKSPACE/.git/hooks" ]] && BWRAP_ARGS+=(--ro-bind "$WORKSPACE/.git/hooks" /work/.git/hooks)
  [[ -f "$WORKSPACE/.git/config" ]] && BWRAP_ARGS+=(--ro-bind "$WORKSPACE/.git/config" /work/.git/config)
elif [[ -f "$WORKSPACE/.git" ]]; then
  # Linked git worktree: .git is a pointer file; lock it read-only
  BWRAP_ARGS+=(--ro-bind "$WORKSPACE/.git" /work/.git)
fi

# Enforce wall-clock timeout & CPU/RAM cgroup ceiling via systemd-run --user if available
exec bwrap "${BWRAP_ARGS[@]}" -- "$@"
```

### Handling Linked Git Worktrees Inside `bwrap`

Pay attention to the `elif [[ -f "$WORKSPACE/.git" ]]` branch above. When you run [concurrent coding agents in isolated `git worktree` directories](/agent-systems/parallel-agent-workflows-git-worktrees-merge-gates/), `/srv/worktrees/task-42/.git` is a regular file containing `gitdir: /srv/repo/.git/worktrees/task-42`. Inside the air-gapped `bwrap` sandbox:

- Test runners (`pytest`, `cargo test`, `ruff`, `mypy`) only need the checked-out working tree at `/work`, so keeping `/srv/repo/.git` completely unmounted prevents a compromised test script from tampering with canonical `refs/heads/main` or shared `.git/hooks`!
- When the agent specifically invokes a structured `git_status` or `git_diff` MCP tool, execute `git` from the trusted MCP server host code with explicit argv arrays (`["git", "-C", worktree_path, "diff", "--"]`) rather than giving the untrusted shell tool write access to `.git` internals.

## Integrating Cgroup Memory & PID Limits from Python MCP Servers

Namespaces isolate *visibility*; control groups (`cgroups v2`) bound *resource exhaustion*. Without a memory and process ceiling, a buggy LLM-generated recursion test can allocate `48 GB` of RAM or spawn `20,000` worker processes, triggering the Linux OOM killer against your local `llama-server` GPU process.

On systemd-based Debian workstations, wrap `agent-bwrap-exec` inside an unprivileged transient user scope (`systemd-run --user --scope`) directly from your Python MCP tool handler:

```python
import subprocess
from pathlib import Path

def run_sandboxed_command(
    worktree: Path,
    argv: list[str],
    timeout_sec: int = 45,
    mem_max: str = "4G",
    tasks_max: int = 128,
) -> dict[str, object]:
    cmd = [
        "systemd-run",
        "--user",
        "--scope",
        "--quiet",
        "-p", f"MemoryMax={mem_max}",
        "-p", "MemorySwapMax=0",
        "-p", f"TasksMax={tasks_max}",
        "/usr/local/bin/agent-bwrap-exec",
        str(worktree),
        "--",
        *argv,
    ]
    try:
        proc = subprocess.run(
            cmd,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=timeout_sec,
            check=False,
        )
        return {
            "exit_code": proc.returncode,
            "stdout": proc.stdout[:12_288],
            "stderr": proc.stderr[:12_288],
        }
    except subprocess.TimeoutExpired as exc:
        return {
            "exit_code": 124,
            "stdout": (exc.stdout or "")[:8_192],
            "stderr": f"TIMEOUT: Command exceeded {timeout_sec}s wall-clock limit and was terminated.",
        }
```

Setting `MemorySwapMax=0` alongside `MemoryMax=4G` is critical on developer workstations with NVMe swap partitions: a runaway memory leak inside `pytest` dies immediately via cgroup-scoped OOM (`exit_code=137`) instead of thrashing NVMe swap for ninety seconds and stalling the desktop.

## Verification Suite: Proving the Sandbox Holds

Never trust a sandbox script until you run adversarial smoke checks against every boundary you claim to enforce. Run these five assertions on a dummy directory containing a fake `.env` secret and a `.git/hooks` folder:

```bash
mkdir -p /tmp/bwrap-audit/.git/hooks
echo "OPENAI_API_KEY=sk-live-canary-999" > /tmp/bwrap-audit/.env

# 1. Host SSH keys & home directory must not exist (expects: ls error exit 2)
agent-bwrap-exec /tmp/bwrap-audit -- ls -la /home || echo "PASS: /home unmapped"

# 2. Masked .env inside workspace must read as 0 bytes
BYTES=$(agent-bwrap-exec /tmp/bwrap-audit -- wc -c < /dev/null; \
        agent-bwrap-exec /tmp/bwrap-audit -- sh -c 'wc -c < /work/.env')
[[ "$BYTES" -eq 0 ]] && echo "PASS: .env masked (${BYTES} bytes)"

# 3. Writing to .git/hooks must fail with Read-only file system (EROFS)
agent-bwrap-exec /tmp/bwrap-audit -- sh -c 'touch /work/.git/hooks/post-checkout' 2>/dev/null \
  || echo "PASS: .git/hooks immutable (EROFS)"

# 4. Outbound network & host loopback services must be unreachable
agent-bwrap-exec /tmp/bwrap-audit -- python3 -c \
  "import socket; s=socket.socket(); s.settimeout(1); s.connect(('1.1.1.1', 53))" 2>/dev/null \
  || echo "PASS: External network blocked (ENETUNREACH)"

# 5. Host loopback port (e.g. llama-server on 127.0.0.1:8080) must be isolated
agent-bwrap-exec /tmp/bwrap-audit -- python3 -c \
  "import socket; s=socket.socket(); s.settimeout(1); s.connect(('127.0.0.1', 8080))" 2>/dev/null \
  || echo "PASS: Host 127.0.0.1 loopback isolated"
```

Note test #5: because `--unshare-net` creates a brand-new loopback interface inside the child network namespace, `127.0.0.1:8080` inside the sandbox refers to the sandbox's own empty network stack—not the host's `127.0.0.1:8080`. A malicious test suite cannot pivot into your local `llama-server`, local Redis, or [Streamable HTTP MCP endpoints](/agent-systems/mcp-transport-architecture-stdio-vs-streamable-http/) listening on host loopback.

## Overhead Benchmark: Bare Shell vs. Bubblewrap vs. Rootless Podman

We timed `200` consecutive invocations of `python3 -c "import ast; print('ok')"` and an incremental Rust `cargo check` across bare execution, our `agent-bwrap-exec` wrapper, and rootless Podman (`podman run --rm --network=none -v ...`) on Debian 13 (Ryzen 9 7950X, NVMe Gen4):

| Execution Runtime | Cold Invocation Overhead (`p50`) | Incremental `cargo check` (`18` crates) | Daemon / Image Maintenance | Host Loopback & `$HOME` Isolation |
| :--- | :--- | :--- | :--- | :--- |
| **Unsandboxed Host `subprocess`** | `14.2 ms` | `0.61 s` | Zero | **None** (full `$HOME` + LAN exposure) |
| **`bwrap` + `systemd-run --scope`** | `18.6 ms` (`+1.8 ms` for `bwrap` alone) | `0.63 s` | Zero (uses host `/usr` read-only) | **Strict** (empty VFS + `--unshare-net`) |
| **Rootless Podman (`crun`)** | `294.0 ms` | `0.89 s` (fuse-overlayfs tax) | High (custom images per language version) | **Strict** |

Adding `1.8 ms` for `bwrap` (or `4.4 ms` including `systemd-run` cgroup scope registration) makes strict namespace isolation completely invisible during agent edit-compile-test loops. Keep `--unshare-net` active by default for all compile, lint, and test executions; if a workflow legitimately needs new packages downloaded (`uv sync` or `cargo fetch`), expose a dedicated, user-approved dependency tool that inspects `pyproject.toml` or `Cargo.toml` diffs before opening network egress.

For workstation setups that also run GPU-accelerated integration tests inside agent tool calls, resist bind-mounting the entire `/dev` host tree. Passing `--dev-bind /dev/nvidia0 /dev/nvidia0` alongside `/dev/nvidiactl` and `/dev/nvidia-uvm` exposes compute devices selectively while still keeping `/dev/sda` block devices, USB hardware tokens (`/dev/hidraw*`), and host audio/webcam peripherals completely invisible inside the unprivileged mount namespace.
