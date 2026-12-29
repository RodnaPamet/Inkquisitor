/** A capability is one host's, for one call (Phase 13.2, D77). */
import type { Capability } from '@/lib/tools/contract';
import { newCapabilityKey } from '@/lib/tools/host/capabilities';

const of = { callId: 'call-0001', instanceId: 'fake-0', commandSha256: 'a'.repeat(64), stateSha256: 'b'.repeat(64), checkpointId: null, effects: ['BUILD'], writes: [], expiresAt: '2026-12-29T00:00:00.000Z' } as unknown as Omit<Capability, 'mac'>;

it('it is good for exactly what it was made for, with the key that made it', () => {
    const key = newCapabilityKey();
    const cap = key.mint(of);
    expect(key.verify(cap)).toBe(true);
    const others: Array<Partial<Capability>> = [
        { callId: 'call-0002' }, { instanceId: 'fake-1' }, { commandSha256: 'c'.repeat(64) as never }, { stateSha256: 'c'.repeat(64) as never }, { checkpointId: 'one' },
        { effects: ['BUILD', 'DESTROY'] }, { writes: ['a.txt' as never] }, { expiresAt: '2027-12-29T00:00:00.000Z' },
        { mac: '' }, { mac: `${cap.mac}00` }, { mac: cap.mac.slice(2) }, { mac: 'zz'.repeat(32) }, { mac: '0'.repeat(64) },
    ];
    for (const over of others) expect([over, key.verify({ ...cap, ...over })]).toEqual([over, false]);
});

it('a host that starts again has another key, so one from before is refused', () => {
    const cap = newCapabilityKey().mint(of);
    expect(newCapabilityKey().verify(cap)).toBe(false);
});
