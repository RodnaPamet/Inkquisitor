# The exporter's tool sandbox

Phase 6.H-b, owner decision D42 ("namespaces in-container"). The exporter runs two
third-party programs over the author's book: **EPUBCheck** (Java) validates every EPUB,
and **headless Chromium** lays the print interior out with Paged.js. The book is
untrusted input to both, so each run happens inside a [bubblewrap](https://github.com/containers/bubblewrap)
sandbox of its own, under CPU and memory caps. The code is `src/lib/export/sandbox.ts`;
its header is the contract, and this page is what an operator needs to know.

## What a tool can and cannot do

Inside its sandbox a tool has:

- **no network** — new network, IPC, PID, UTS and cgroup namespaces (`--unshare-all`):
  only a loopback interface nobody listens on;
- **a read-only root** holding `/usr`, the host's `/bin`, `/lib`, `/lib64` and `/sbin`
  (or their symlinks), the dynamic loader's cache, and the tool's own install directory
  (and the targets of the symlinks in it, such as a JDK's `conf`);
- **one writable directory**: the run's private temporary directory (mode 0700), which
  the exporter creates and removes;
- a minimal `/proc` and `/dev`; no `/etc` beyond the loader's cache, no `/home`, `/run`,
  `/var` or host `/tmp` — so neither the app's files, its env files, `/etc/passwd` nor
  another run's files exist inside;
- an environment of its own (`--clearenv`): `PATH`, `HOME` and `TMPDIR` (the private
  directory), `LANG`, `TZ`, and for Chromium the `FONTCONFIG_FILE` naming the one font
  directory it may read (the bundled Noto Sans, a last resort). No secret of the
  exporter's reaches a tool.

It dies with its parent (`--die-with-parent`), has no controlling terminal
(`--new-session`), writes no core files, and cannot write a file past its size cap.

**Caps.** A watchdog polls the tool's process tree every 100 ms and kills the whole
tree (SIGKILL) when its summed CPU time or its resident memory passes the cap:

| tool | CPU | memory | largest file |
| --- | --- | --- | --- |
| EPUBCheck | 240 s | 2 GiB (the JVM heap is half of it) | 64 MiB |
| Chromium | 600 s | 3 GiB | 512 MiB |

The existing wall-clock timeouts and output caps stay beside them. A cap reached is a
named failure on the export: `RENDER_MEMORY_LIMIT`, `RENDER_CPU_LIMIT`,
`VALIDATOR_MEMORY_LIMIT`, `VALIDATOR_CPU_LIMIT`; a sandbox that cannot start is
`SANDBOX_UNAVAILABLE`.

**Chromium's own sandbox stays on** when the exporter runs as a non-root user (the
image's `exporter` user): Chromium's namespace sandbox then confines each renderer
inside bubblewrap's sandbox, a second wall around the process that parses the page.
As root (a development container) Chromium refuses its own sandbox, and the exporter
passes `--no-sandbox` there; bubblewrap's sandbox still holds. The renderer also keeps
its 6.2 defences: the page is set with `setContent`, every request is aborted, and the
document's own CSP allows nothing but its two inline scripts.

## What the container must allow

bubblewrap is unprivileged: it builds the sandbox from **unprivileged user namespaces**.
The exporter image installs it (`apk add bubblewrap`, `EXPORT_BWRAP_PATH=/usr/bin/bwrap`)
and runs as a non-root user with no added capabilities. Two things on the host side
commonly refuse user namespaces, and the container must be allowed past both:

1. **Docker's default seccomp profile** refuses `clone`/`unshare` with
   `CLONE_NEWUSER` to a process without `CAP_SYS_ADMIN`. Run the exporter with
   `security_opt: [seccomp=unconfined]` (as `docker-compose.yml` does), or with a
   custom profile derived from Docker's default that allows `clone`, `clone3` and
   `unshare` with namespace flags. Never grant `CAP_SYS_ADMIN` or `--privileged`
   instead: that gives the exporter far more than the sandbox needs.
2. **AppArmor on Ubuntu 23.10 and later** restricts unprivileged user namespaces to
   binaries with a profile allowing them
   (`kernel.apparmor_restrict_unprivileged_userns=1`). Either run the container with
   `security_opt: [apparmor=unconfined]` (as `docker-compose.yml` does) or give
   bubblewrap a profile with `userns,`; on a host where the restriction applies to the
   container's processes, `sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`
   lifts it (CI's Test and E2E jobs do this on their throwaway runners).

The kernel must also have user namespaces enabled (`/proc/sys/user/max_user_namespaces`
above 0), which every current distribution does by default.

## How a misconfiguration shows

The exporter **probes** bubblewrap at start: it starts a shell in a sandbox of the
same shape, which must find its private directory writable and no `/etc/passwd`.

- **Production** (`NODE_ENV=production`) refuses to start when the probe fails, with a
  `[startup] FATAL` line naming the reason (`BWRAP_NOT_FOUND`, `BWRAP_FAILED_TO_RUN`,
  `BWRAP_REFUSED` — usually user namespaces refused — or `POLICY_NOT_HELD`).
  Production also refuses `EXPORT_SANDBOX=off`.
- **Development and test** start with a `[startup] WARN`; an export that needs a tool
  then fails `SANDBOX_UNAVAILABLE` rather than running it unsandboxed.
- `EXPORT_SANDBOX=off` runs the tools **without** bubblewrap, still under the CPU and
  memory caps, for a development machine that has none. It is never set in CI or in an
  image.

## Running the tests

The sandbox's own tests (`tests/integration/export-sandbox.test.ts`) run when
`EXPORT_TOOLS=1` and the sandbox is on: a hostile EPUB and a hostile print document
that try to read `/etc/passwd`, a file in the app's directory and an env file, and to
reach a local HTTP server, get none of them; a memory bomb and a CPU spin in each tool
are killed and named. They are skipped only under `EXPORT_SANDBOX=off`. Locally,
`bash scripts/fetch-bubblewrap.sh .tools/bubblewrap` fetches the same pinned build CI
uses (checksum verified); point `EXPORT_BWRAP_PATH` at `.tools/bubblewrap/usr/bin/bwrap`.
