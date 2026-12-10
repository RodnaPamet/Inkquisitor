/**
 * APPLE'S CLIENT SECRET (Phase 7.2, D44). "Sign in with Apple" takes no stored secret: the client secret is a JWT the
 * deployment signs itself (ES256) with the private key of a "Sign in with Apple" key, naming the team, the key and
 * the Services ID. Apple accepts one for at most six months.
 *
 *   header   { alg: "ES256", kid: <APPLE_KEY_ID> }
 *   payload  { iss: <APPLE_TEAM_ID>, iat, exp, aud: "https://appleid.apple.com", sub: <APPLE_CLIENT_ID> }
 *
 * The key material is configuration (`APPLE_PRIVATE_KEY`, the .p8 file's PEM; `\n` may be written literally); the JWT
 * is made in memory and never stored or logged. `currentAppleClientSecret` keeps one and makes the next when the one
 * it holds is within `APPLE_SECRET_REFRESH_BEFORE_MS` of its end, so a long-lived process never presents an expired
 * one. Synchronous (node:crypto): the provider's options read it as a plain value.
 */
import { createPrivateKey, sign, type KeyObject } from 'node:crypto';

export const APPLE_AUDIENCE = 'https://appleid.apple.com';
/** A secret's life: 150 days (Apple's limit is six months). */
export const APPLE_SECRET_TTL_SECONDS = 150 * 24 * 60 * 60;
/** A held secret is replaced when it has less than this left. */
export const APPLE_SECRET_REFRESH_BEFORE_MS = 30 * 24 * 60 * 60 * 1000;

export interface AppleKeyMaterial {
    clientId: string;
    teamId: string;
    keyId: string;
    /** The .p8 key's PEM. A literal `\n` stands for a line break (an env file's one-line form). */
    privateKey: string;
}

const b64url = (input: string | Buffer): string => Buffer.from(input).toString('base64url');

/** The PEM as the key parser takes it: literal `\n` sequences become line breaks. */
export function applePrivateKeyPem(raw: string): string {
    return raw.includes('\\n') ? raw.replace(/\\n/g, '\n') : raw;
}

const NOT_A_P256_KEY = 'APPLE_PRIVATE_KEY is not an EC P-256 private key (a "Sign in with Apple" .p8 key).';

/** The parsed key, or a throw that names the variable and nothing of its value (a parser's own message is dropped). */
function parseApplePrivateKey(raw: string): KeyObject {
    let key: KeyObject;
    try {
        key = createPrivateKey(applePrivateKeyPem(raw));
    } catch {
        throw new Error(NOT_A_P256_KEY);
    }
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw new Error(NOT_A_P256_KEY);
    return key;
}

/**
 * Why `raw` cannot sign a client secret, or null when it can. The start-up check asks it: next-auth reads the secret
 * on every request it handles, so a key that does not parse would otherwise be found by the first visitor.
 */
export function applePrivateKeyProblem(raw: string): string | null {
    try {
        parseApplePrivateKey(raw);
        return null;
    } catch {
        return NOT_A_P256_KEY;
    }
}

/** Sign a client secret valid from `now` for `APPLE_SECRET_TTL_SECONDS`. Throws when the key is not an EC P-256 key. */
export function appleClientSecret(material: AppleKeyMaterial, now: Date = new Date()): string {
    const key = parseApplePrivateKey(material.privateKey);
    const iat = Math.floor(now.getTime() / 1000);
    const header = b64url(JSON.stringify({ alg: 'ES256', kid: material.keyId, typ: 'JWT' }));
    const payload = b64url(JSON.stringify({ iss: material.teamId, iat, exp: iat + APPLE_SECRET_TTL_SECONDS, aud: APPLE_AUDIENCE, sub: material.clientId }));
    const signature = sign('sha256', Buffer.from(`${header}.${payload}`), { key, dsaEncoding: 'ieee-p1363' });
    return `${header}.${payload}.${b64url(signature)}`;
}

let held: { secret: string; expiresAtMs: number; of: string } | null = null;

/** The secret to present now: the held one while it has life left, else a new one. */
export function currentAppleClientSecret(material: AppleKeyMaterial, now: Date = new Date()): string {
    const of = `${material.clientId}\u0000${material.teamId}\u0000${material.keyId}`;
    if (held && held.of === of && held.expiresAtMs - now.getTime() > APPLE_SECRET_REFRESH_BEFORE_MS) return held.secret;
    const secret = appleClientSecret(material, now);
    held = { secret, expiresAtMs: now.getTime() + APPLE_SECRET_TTL_SECONDS * 1000, of };
    return secret;
}

/** For tests: forget the held secret. */
export function _resetAppleClientSecretForTests(): void {
    held = null;
}
