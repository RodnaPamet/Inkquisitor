import fs from 'node:fs';

/** The app data the servers shared (./playwright.config.ts). */
export default function removeAppData(): void {
    if (process.env.LOCAL_E2E_APP_DATA) fs.rmSync(process.env.LOCAL_E2E_APP_DATA, { recursive: true, force: true });
}
