/**
 * What the page says of the system it runs on (Phase 13.2): off Linux, a program of ours is watched every few seconds and
 * has no hard limit on its memory (`launch.ts`). Apart from that file, because a page may ask this and never that.
 */
export const hasLimitedProtection = (platform: NodeJS.Platform = process.platform): boolean => platform !== 'linux';
