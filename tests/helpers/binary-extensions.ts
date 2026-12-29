/**
 * File extensions whose contents are **bytes, not source text**.
 *
 * WHY THIS IS SHARED
 * ──────────────────
 * A repo-wide sweep needs an answer to "is this file source?", and every
 * sweep must get the SAME answer:
 *
 *   - `tests/guards/no-secrets.test.ts` — scans every tracked file for
 *     secret-shaped strings. A PNG's entropy trips pattern matchers.
 *
 *   - `.gitattributes` (Phase 10.1) — every extension here is `binary` there, so
 *     git never changes a byte of one in a Windows checkout
 *     (`tests/unit/line-endings.test.ts` holds the two lists equal).
 *   - `tests/guards/model-provider-host-single-seam.test.ts` — reads every other
 *     file of the first-party roots, whatever its language.
 *
 * A further sweep must import this set rather than copy it, because divergence
 * between two copies would make one sweep narrower than it claims without
 * anything failing.
 *
 * SCOPE. Extension-only, deliberately. The tempting second test — "read the
 * first KB and look for a NUL" — is how `no-secrets.test.ts` additionally
 * classifies *unknown* extensions, and it is exactly the wrong instrument for
 * the control-byte guard: it would skip precisely the files that carry the
 * defect, the same blindness as `grep -I`. So that sniff stays local to
 * `no-secrets.test.ts`; only the extension set is shared.
 *
 * MEMBERSHIP. An extension belongs here when a correct file of that type
 * cannot be read as text. Minified JS, SVG, CSV, SQL and lockfiles are text
 * however unpleasant, and are NOT members.
 */
export const BINARY_EXTENSIONS: ReadonlySet<string> = new Set([
    '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.tiff',
    '.pdf', '.zip', '.tar', '.gz', '.tgz', '.bz2', '.xz', '.7z',
    '.woff', '.woff2', '.ttf', '.otf', '.eot',
    '.mp3', '.mp4', '.webm', '.mov', '.wav',
    '.so', '.dll', '.dylib', '.exe', '.wasm',
    '.psd', '.sketch', '.fig',
    // 3D and engine assets and their images (Phase 10.1): some FBX files are text, and none is ever read as source here.
    '.glb', '.hdr', '.exr', '.fbx', '.blend', '.usdc', '.uasset', '.umap', '.mb',
    // Certificate and key containers, which the file-name guard refuses by name as well.
    '.p12', '.pfx',
]);
