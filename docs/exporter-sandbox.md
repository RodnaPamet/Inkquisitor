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
- **one writable directory**: the run's private directory (mode 0700), at the path of the
  directory the exporter creates and removes, but **a tmpfs of its own inside the
  sandbox** (`--perms 0700 --size N --tmpfs`, issue #96): 128 MiB for EPUBCheck, 256 MiB
  for Chromium. A tool that writes past it gets "no space left on device" — never the
  exporter's own `/tmp` — and is stopped and named (below). What the exporter wrote there
  for the tool (the EPUB; the fontconfig file) is bound into it **read-only**, file by
  file; nothing a tool writes is read back (EPUBCheck's report comes over stdout,
  Chromium's PDF over its DevTools pipe), so it goes with the sandbox;
- **no capabilities** (`--cap-drop ALL`): even a tool started by root (a development
  container) holds none inside its user namespace, so it cannot remount the read-only
  root writable or mount anything of its own;
- a fresh `/proc` for its own PID namespace and a minimal `/dev`, **read-only**
  (`--remount-ro /dev`), so the private directory is the only place a write lands; no `/etc` beyond the loader's cache, no `/home`, `/run`,
  `/var` or host `/tmp` — so neither the app's files, its env files, `/etc/passwd` nor
  another run's files exist inside;
- an environment of its own (`--clearenv`): `PATH`, `HOME` and `TMPDIR` (the private
  directory), `LANG`, `TZ`, and for Chromium the `FONTCONFIG_FILE` naming the one font
  directory it may read (the bundled Noto Sans, a last resort). No secret of the
  exporter's reaches a tool.

It dies with its parent (`--die-with-parent`), has no controlling terminal
(`--new-session`), writes no core files, and cannot write a file past its size cap.
The exporter refuses to build a sandbox that binds `/`, the app's own directory or a
directory holding it (`READ_ONLY_PATH_REFUSED`), so a misconfigured tool path can never
put the app's files, its env files or its storage inside.

**Caps.** A watchdog polls the tool's process tree every 100 ms and kills the whole
tree (SIGKILL) when its summed CPU time or its memory passes the cap, or its private
directory is full:

| tool | CPU | memory (directory included) | private directory | largest file |
| --- | --- | --- | --- | --- |
| EPUBCheck | 240 s | 768 MiB (the JVM heap is half of what the directory leaves: 320 MiB) | 128 MiB | 64 MiB |
| Chromium | 600 s | 1 GiB (768 MiB for the processes when the directory is full) | 256 MiB | 512 MiB |

**The directory is counted within the memory cap** (owner decision, issue #96): tmpfs
pages are memory, so the watchdog adds what the directory holds to the processes' memory,
and a directory not smaller than its memory cap is refused when the sandbox is built
(`DISK_LIMIT_REFUSED`). It reads the directory with `statfs` through a process inside the
sandbox (`/proc/<pid>/root/<dir>`), which the exporter may read because it owns the
sandbox's user namespace. The size alone does not identify the sandbox's directory: the
exporter's own `/tmp` is a tmpfs too, and a process outside the sandbox (bubblewrap's
first one, listed first in the tree) sees the host's directory there. So a process is
read only when it is in ANOTHER mount namespace than the exporter's, the directory it
sees is ANOTHER device than the host's directory, and that directory is a tmpfs of
exactly the asked size (`privateDirUsage`). Before the review of issue #96 only the size
was asked, and while production's `/tmp` was 256 MiB, EPUBCheck's size then, the
watchdog read the container's `/tmp` instead of EPUBCheck's tmpfs. The directory is
**full** when less than 1 MiB is free (`OUT_OF_SPACE_RESERVE_BYTES`), so a large write
refused near the end is named too. A tool that fills the directory and exits before the
watchdog looks is named as well: the sandbox's shell runs the tool as its child, and when
the tool fails and 1 MiB cannot be written in the directory, it says so on stderr and
exits 75, which the exporter reads as the same cap (Chromium: when its launch fails; a
browser that dies mid-render is named only by the watchdog, because playwright keeps its
stderr after the launch).

The existing wall-clock timeouts and output caps stay beside them. A cap reached is a
named failure on the export: `RENDER_MEMORY_LIMIT`, `RENDER_CPU_LIMIT`,
`RENDER_OUT_OF_SPACE`, `VALIDATOR_MEMORY_LIMIT`, `VALIDATOR_CPU_LIMIT`,
`VALIDATOR_OUT_OF_SPACE`; a sandbox that cannot start is `SANDBOX_UNAVAILABLE`. Under
`EXPORT_SANDBOX=off` (a development machine) there is no tmpfs: the directory is the
host's, and only the largest-file cap bounds a write.

**A cap ends the run at once, and the run waits for the tree to be gone.** The run
settles the moment the watchdog trips: it never waits on the tool's driver or its
output to notice the kill (playwright can leave a call pending for ever when the
browser dies under it, and a process outside the killed tree can hold the tool's
output open). The kill takes the tree and every process whose command line names the
run's private directory (bubblewrap's sandbox process, killed before its setup asked
to die with its parent, is outside the tree), and is repeated and awaited until
nothing of it is alive (at most 5 s), so no run starts beside the remains of the last.

**Chromium's own sandbox stays on** when the exporter runs as a non-root user (the
image's `exporter` user): Chromium's namespace sandbox then confines each renderer
inside bubblewrap's sandbox, a second wall around the process that parses the page.
As root (a development container) Chromium refuses its own sandbox, and the exporter
passes `--no-sandbox` there; bubblewrap's sandbox still holds. The renderer also keeps
its 6.2 defences: the page is set with `setContent`, every request is aborted, and the
document's own CSP allows nothing but its two inline scripts.

## Fitting the container

The tools' processes and their tmpfs pages are charged to the exporter container's
memory cgroup, beside the exporter's own Node process and its `/tmp`. A cap above the
container's `mem_limit` is no cap: the kernel's OOM killer fires first, possibly on Node
itself, nothing is named and the export is left RUNNING. So the caps are fitted UNDER the
container (owner decision, 2026-12-12), from measured peaks.

**Measured** (2026-12-12, the 150,000-word load book — the export load test's own shape,
60 scenes of 2,500 words — and `largePayload(150_000)`; the exporter's modules run as an
unprivileged user so Chromium's own sandbox was on; peak tree memory as the watchdog counts
it, every process's private resident pages plus the largest shared set, plus the tmpfs):

| | peak tree memory | in its private directory | Node beside it (RSS / V8 heap used) |
| --- | --- | --- | --- |
| EPUBCheck | 207 MiB | 0 | 258 MiB / 94 MiB |
| Chromium (364 and 483 pages) | 461–510 MiB | 1.6 MiB | 325 MiB / 98 MiB |

Both passed again with the caps below in force. The Chromium build was headless shell
revision 1243 (the pinned `playwright-core` names 1255).

**The budget.** Both hosts give the exporter `mem_limit: 2048m` (the Mac Mini's override
leaves the exporter alone). One export runs one tool at a time (the exporter's queue has a
concurrency of 1), so the budget holds the larger cap:

```
  1024 MiB  Chromium's cap (processes + its 256 MiB directory); EPUBCheck's is 768
+  384 MiB  the exporter's V8 heap, stated (NODE_OPTIONS --max-old-space-size=384)
+  256 MiB  the exporter's /tmp (size=256m)
= 1664 MiB, leaving 384 MiB of the 2048 for Node outside its heap (measured about 220 MiB)
```

Chromium's processes may use 768 MiB, 1.5 times the measured peak; EPUBCheck's tree 640
MiB with a 320 MiB heap, three times its peak. `tests/unit/deploy/exporter-memory-budget.test.ts`
reads both compose files and the caps from code and fails when the larger cap, the stated
heap and `/tmp` leave less than 256 MiB of headroom on either host. A larger book, a
larger cap or a smaller container is a change to that arithmetic, made here first.

## What the container must allow

bubblewrap is unprivileged: it builds the sandbox from **unprivileged user namespaces**
and its own mounts. The exporter image installs it (`apk add bubblewrap`,
`EXPORT_BWRAP_PATH=/usr/bin/bwrap`) and runs as a non-root user with no added
capabilities. Three things on the host side refuse what it needs, and the container
must be allowed past each (owner decision, 2026-12-05), exactly as `docker-compose.yml`
does it:

1. **Docker's default seccomp profile** allows `clone`, `unshare`, `setns`, `mount` and
   `umount2` only to a process holding `CAP_SYS_ADMIN`, and `pivot_root` not at all.
   Run the exporter with **`deploy/exporter/seccomp.json`**
   (`security_opt: [seccomp=./deploy/exporter/seccomp.json]`): Docker's default profile,
   unchanged, plus ONE rule allowing those six calls. `clone3` keeps the default's
   `ENOSYS` (callers fall back to `clone`). The profile is taken from github.com/moby/moby
   at commit `b33fe34839bab1cf65323dfc413a54eeaae137c9`
   (`vendor/github.com/moby/profiles/seccomp/default.json`, Apache-2.0; NOTICE), and
   `tests/unit/exporter-seccomp.test.ts` holds it to that file plus the one rule, and
   holds compose to it. **Never `seccomp=unconfined`**, never `CAP_SYS_ADMIN` and never
   `--privileged`: each gives the exporter far more than the sandbox needs. When Docker
   moves its default, take the new file at a pinned commit, append the same rule, and
   record the commit and hash in the test.
2. **Docker's masked `/proc` paths.** By default Docker mounts over parts of the
   container's `/proc` (`/proc/kcore`, `/proc/sys` …), and the kernel then refuses a
   fresh `proc` mount in a new PID namespace ("Can't mount proc on /newroot/proc").
   Run the exporter with `security_opt: [systempaths=unconfined]`. This unmasks `/proc`
   for the exporter's own processes, which hold no capability; each tool sees only the
   `/proc` of its own PID namespace.
3. **AppArmor.** Docker's `docker-default` profile denies `mount`, and on Ubuntu 23.10
   and later the host restricts unprivileged user namespaces to binaries with a profile
   allowing them (`kernel.apparmor_restrict_unprivileged_userns=1`). Run the container
   with `security_opt: [apparmor=unconfined]`, or give it a profile allowing `userns,`
   and the sandbox's mounts; on a host where the restriction applies to the container's
   processes, `sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` lifts it (CI's
   Test and E2E jobs do this on their throwaway runners).

Outside Compose the same three options apply: `docker run --security-opt
seccomp=deploy/exporter/seccomp.json --security-opt systempaths=unconfined
--security-opt apparmor=unconfined …`.

The kernel must also have user namespaces enabled (`/proc/sys/user/max_user_namespaces`
above 0), which every current distribution does by default.

### The rest of the container's confinement (7.4)

Production's compose file (`deploy/docker-compose.prod.yml`) confines the exporter's
container further, and none of it takes what bubblewrap needs:

- **`cap_drop: [ALL]`**. A new user namespace begins with a full capability set and
  bounding set of its own, whatever its parent's (the kernel sets them when it creates
  the namespace), so bubblewrap builds the sandbox from an empty bounding set exactly as
  it does with the default one. Checked by running bubblewrap's sandbox shape as an
  unprivileged user with an empty bounding set and `no_new_privs` set.
- **`no-new-privileges:true`**. bubblewrap (not installed setuid) sets `no_new_privs` on
  every tool itself, so every tool already ran under it; the container now does too.
  Chromium's own sandbox is its namespace sandbox, which works under it.
- **`read_only: true`**. Every file the exporter writes is under `/tmp` (a tmpfs of
  256 MiB, counted in the memory budget above: each run's inputs — the EPUB, the fallback fonts, the fontconfig file) or the
  storage volume. Nothing else in the image is written at run time. What a TOOL writes
  (Chromium's profile, the JVM's temporary files) lands in its sandbox's own tmpfs, not
  here; an EPUB past `EXPORT_MAX_BYTES` (200 MiB) is refused `TOO_LARGE` before it is
  written, and a full `/tmp` while writing one is `VALIDATOR_OUT_OF_SPACE`.
- **`pids_limit: 1024`**. Threads count against it; Chromium's and the JVM's together use
  a few hundred at most, one build at a time.

`tests/unit/deploy/compose-prod.test.ts` holds all four, and the size of `/tmp`. A change that needs any of them
lifted is a finding to explain in the pull request, never a quiet edit.

### OrbStack (the Mac Mini, D47)

On the Mac Mini the containers run in OrbStack's Linux machine, an arm64 Linux kernel of
OrbStack's own, not macOS. The same three options apply and are set by the same compose
file (the Mac override changes nothing about the exporter):

1. **The seccomp profile** is Docker's, and OrbStack's Docker engine reads
   `security_opt: [seccomp=…]` as any Docker engine does. The profile's rules are by system
   call name, so the one added rule covers arm64 too (`clone`, `unshare`, `setns`, `mount`,
   `umount2`, `pivot_root` all exist there under those names).
2. **`systempaths=unconfined`** is a Docker engine option and behaves the same.
3. **AppArmor**: `apparmor=unconfined` is set as everywhere. Where OrbStack's kernel
   enforces no AppArmor profile it changes nothing; where it does, it lifts the
   `docker-default` profile's `mount` denial exactly as on a Linux host. Ubuntu's
   `apparmor_restrict_unprivileged_userns` is a setting of Ubuntu's kernels, not
   OrbStack's.

**Unprivileged user namespaces** must be enabled in OrbStack's kernel
(`/proc/sys/user/max_user_namespaces` above 0), as they are in every current release.
**This has not been run on a Mac from here**: 7.4 was built without one. The exporter
proves it at every start: its bubblewrap probe runs, and in production a refusal stops the
exporter with a `[startup] FATAL` naming the reason, before any export runs. So the first
apply on the Mac Mini is the test: if the `exporter` service is unhealthy, read its log
for that line. `BWRAP_REFUSED` there means OrbStack's kernel refused the user namespace,
and the fix is in OrbStack, never `EXPORT_SANDBOX=off` (production refuses it) or
`seccomp=unconfined`.

The image is the same multi-architecture `inkquisitor-exporter`: its arm64 build installs
Alpine's arm64 bubblewrap, JRE and Chromium.

## How a misconfiguration shows

The exporter **probes** bubblewrap at start: it starts a shell in a sandbox of the
same shape, which must find its private directory writable, no `/etc/passwd`, `/dev`
read-only and no capability in its effective set.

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
are killed and named; and a stand-in in each tool's place that writes past its private
directory gets "no space" and is named out of space, whether it then exits or lingers. They are skipped only under `EXPORT_SANDBOX=off`. Locally,
`bash scripts/fetch-bubblewrap.sh .tools/bubblewrap` fetches the same pinned build CI
uses (checksum verified); point `EXPORT_BWRAP_PATH` at `.tools/bubblewrap/usr/bin/bwrap`.
