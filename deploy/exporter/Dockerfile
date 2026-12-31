# The EXPORTER image (Phase 6.2, owner decision D39): the export queue's only
# consumer, in an image of its own so the app and worker images carry neither a
# JRE nor a browser. It runs `node dist/exporter.mjs` (scripts/exporter.ts):
# export builds and their heartbeat, nothing else.
#
#   docker build -f deploy/exporter/Dockerfile -t inkquisitor-exporter .
#
# What it adds to the worker's runtime:
#   - a headless JRE, for EPUBCheck;
#   - EPUBCheck, PINNED by version and verified against its SHA-256 at build
#     (a mismatch fails the build; never fetch "latest");
#   - Chromium, which playwright-core drives to lay the print interior out with
#     Paged.js (no network: the renderer aborts every request);
#   - the two bundled SIL OFL book fonts and the Noto serif fallbacks
#     (assets/fonts), and the bible PDF's Noto Sans (fonts/, also the print
#     renderer's last-resort face), read from <cwd> at run time;
#   - bubblewrap (Phase 6.H-b, D42), which runs EPUBCheck and Chromium each in
#     a sandbox of its own: no network, a read-only root with one private
#     writable directory, CPU and memory caps. It needs UNPRIVILEGED USER
#     NAMESPACES and its own mounts, which Docker refuses by default; run it
#     with deploy/exporter/seccomp.json, systempaths=unconfined and
#     apparmor=unconfined, as docker-compose.yml does. See
#     docs/exporter-sandbox.md for what the container must allow. In
#     production the exporter refuses to start when the sandbox cannot run.
#
# CI's Docker check builds it and gates it with Trivy exactly as the app image
# (CRITICAL,HIGH, ignore-unfixed).

# ─── Stage 1: Dependencies ─────────────────────────────────
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
ENV HUSKY=0
RUN npm ci

# ─── Stage 2: Builder ──────────────────────────────────────
FROM node:24-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
# dist/exporter.mjs and dist/exporter-healthcheck.mjs (and the worker's two,
# unused here): first-party code inlined, node_modules external.
RUN node scripts/build-worker.mjs
RUN npm prune --omit=dev

# ─── Stage 3: EPUBCheck, pinned and verified ───────────────
# The downloads the script may reuse (#128): EMPTY here, so a plain build fetches
# everything. The App images workflow replaces this stage with a named build
# context (`--build-context epubcheck-downloads=<dir>`) holding the files it kept
# in the Actions cache; the script checks each against its SHA-256 either way.
FROM scratch AS epubcheck-downloads

FROM node:24-alpine AS epubcheck
RUN apk add --no-cache bash curl unzip
# The version and SHA-256 live in the script alone (CI's Test job runs it too).
COPY scripts/fetch-epubcheck.sh /tmp/fetch-epubcheck.sh
COPY --from=epubcheck-downloads / /tmp/epubcheck-downloads/
ENV EPUBCHECK_DOWNLOADS=/tmp/epubcheck-downloads
RUN bash /tmp/fetch-epubcheck.sh /opt/epubcheck && test -f /opt/epubcheck/epubcheck.jar

# ─── Stage 4: Runner ──────────────────────────────────────
FROM node:24-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production

# The same floors as the app image, plus the JRE and Chromium. `--upgrade`
# takes every fixed version the index holds of a package it is NAMED, never of
# one pulled in as a dependency: so a dependency with an advisory gets a floor
# of its own (sqlite-libs, Chromium's: CVE-2026-154739, fixed in 3.54.1-r2).
RUN apk add --no-cache --upgrade "openssl>=3.5.10-r0" "busybox>=1.38.0-r12" \
        "sqlite-libs>=3.54.1-r2" openjdk21-jre-headless chromium bubblewrap

RUN rm -rf /usr/local/lib/node_modules/npm \
           /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm \
           /usr/local/bin/npx \
           /usr/local/bin/corepack \
           /root/.npm \
    && ! command -v npm \
    && ! command -v npx

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 exporter

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/fonts ./fonts
COPY --from=builder /app/assets/fonts ./assets/fonts
COPY --from=epubcheck /opt/epubcheck /opt/epubcheck

ENV EPUBCHECK_JAR=/opt/epubcheck/epubcheck.jar
ENV EPUBCHECK_JAVA=/usr/lib/jvm/default-jvm/bin/java
ENV EXPORT_CHROMIUM_PATH=/usr/bin/chromium-browser
ENV EXPORT_BWRAP_PATH=/usr/bin/bwrap

# Fail the build, not the first export, if a path above is wrong.
# EPUBCheck runs from its class path (its manifest names jars the fetch replaced), as the exporter runs it.
RUN "$EPUBCHECK_JAVA" -cp "$EPUBCHECK_JAR:/opt/epubcheck/lib/*" com.adobe.epubcheck.tool.Checker --version \
    && test -x "$EXPORT_CHROMIUM_PATH" \
    && "$EXPORT_BWRAP_PATH" --version

# The stored-objects directory the deployed stack mounts (7.4), uid 1001 as in the app image.
RUN chown -R exporter:nodejs /app && mkdir -p /data/storage && chown 1001:1001 /data/storage

USER exporter

HEALTHCHECK --interval=60s --timeout=10s --start-period=60s --retries=3 CMD ["node", "dist/exporter-healthcheck.mjs"]

CMD ["node", "dist/exporter.mjs"]
