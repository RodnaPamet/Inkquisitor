/**
 * WHAT A TOOL IS SHOWN SO THAT IT MAY ACT (Phase 13.2, D77): one capability for one call, signed with a key this host
 * makes as it starts and tells nobody. It is never stored, printed or handed to an adapter, which gets `verify` alone.
 * So one from before a restart is refused: its key is gone.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { capabilityText } from '../command';
import type { Capability } from '../contract';

export interface CapabilityKey {
    mint(of: Omit<Capability, 'mac'>): Capability;
    verify(cap: Capability): boolean;
}

export function newCapabilityKey(): CapabilityKey {
    const key = randomBytes(32);
    const macOf = (of: Omit<Capability, 'mac'>): Buffer => createHmac('sha256', key).update(capabilityText(of), 'utf8').digest();
    return {
        mint: (of) => ({ ...of, mac: macOf(of).toString('hex') }),
        verify: (cap) => {
            const said = Buffer.from(cap.mac, 'hex');
            const right = macOf(cap);
            return said.length === right.length && timingSafeEqual(said, right);
        },
    };
}
