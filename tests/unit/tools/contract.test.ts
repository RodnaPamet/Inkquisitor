/** The tables and the readers of the tool contract (Phase 13.1). */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ADAPTER_ERRORS, adapterError, appliedSchema, CHANGES_MAX, ERROR_DETAIL_MAX_CHARS, readAnswer, readBackSchema, refusalSchema, settleUnknown, stateSchema, UNKNOWN_REASONS, verdictOf, type Change, type ReadBack, type Sha256 } from '@/lib/tools/contract';
import { capabilityText, checkCommand, commandSha256, isCallId, planText, sha256Of } from '@/lib/tools/command';
import { COMMANDS } from '@/lib/tools/catalogue';
import type { Command } from '@/lib/tools/contract';
import { bundledSpecifiers, resolveSpecifier } from '../../helpers/client-import-graph';
import { REPO_ROOT } from '../../helpers/repo-files';

const HASH = 'a'.repeat(64) as Sha256;

it('there are 24 refusals, each with its retry rule', () => {
    expect(Object.keys(ADAPTER_ERRORS)).toHaveLength(24);
    for (const [code, retry] of Object.entries(ADAPTER_ERRORS)) {
        expect(['SAFE', 'AFTER_FIX', 'NEVER']).toContain(retry);
        expect(adapterError(code as keyof typeof ADAPTER_ERRORS).retry).toBe(retry);
    }
    // the same call may be sent again only where nothing was started
    expect(Object.entries(ADAPTER_ERRORS).filter(([, r]) => r === 'SAFE').map(([c]) => c).sort()).toEqual(['ABORTED_BEFORE_START', 'BUSY', 'NOT_CONNECTED', 'TIMEOUT_BEFORE_START']);
    expect(UNKNOWN_REASONS).toHaveLength(5);
});

const difference: Change = { op: 'CREATE', inkId: 'ink00000001', where: '/x', fields: [], editedByHand: false };
const back = (checked: number, expected: number, differences: Change[], stateSha256 = HASH): ReadBack => ({ verdict: verdictOf(checked, expected, differences), checked, expected, differences, stateSha256 });

it('a read-back settles an UNKNOWN: matched, or as it was before, or the author', () => {
    const other = 'b'.repeat(64) as Sha256;
    expect(settleUnknown(HASH, back(2, 2, []))).toBe('EXECUTED');
    expect(settleUnknown(HASH, back(2, 2, [difference]))).toBe('FAILED');
    expect(settleUnknown(HASH, back(2, 2, [difference], other))).toBe('ASK_AUTHOR');
    expect(settleUnknown(HASH, back(0, 2, []))).toBe('ASK_AUTHOR'); // nothing was checked: not even that nothing happened
    expect(verdictOf(0, 0, [])).toBe('NOT_ASSESSED');
    expect(verdictOf(1, 2, [])).toBe('MISMATCHED');
});

it("a tool's own verdict and its own retry rule are refused, not believed", () => {
    const figures = { checked: 0, expected: 1, differences: [], stateSha256: HASH };
    expect(readBackSchema.parse(figures)).toEqual({ ...figures, verdict: 'NOT_ASSESSED' });
    expect(readBackSchema.safeParse({ ...figures, verdict: 'MATCHED' }).success).toBe(false);
    expect(refusalSchema.parse({ code: 'TOOL_ERROR' })).toEqual({ code: 'TOOL_ERROR', retry: 'NEVER' });
    expect(refusalSchema.safeParse({ code: 'TOOL_ERROR', retry: 'SAFE' }).success).toBe(false);
    expect(refusalSchema.safeParse({ code: 'TOOL_ERROR', detail: 'x'.repeat(ERROR_DETAIL_MAX_CHARS + 1) }).success).toBe(false);
});

it('an answer is measured before it is read, and read strictly', () => {
    const state = { stateSha256: HASH, unsaved: false, busy: 'NO', objects: [], truncated: false };
    const text = JSON.stringify(state);
    expect(readAnswer(text, stateSchema, 1_000)).toEqual({ ok: true, value: state });
    expect(readAnswer(text, stateSchema, text.length - 1)).toEqual({ ok: false, why: 'TOO_LARGE' });
    expect(readAnswer(JSON.stringify('é'.repeat(60)), z.string(), 100)).toEqual({ ok: false, why: 'TOO_LARGE' }); // bytes, not characters
    for (const bad of ['', '{', 'null', JSON.stringify({ ...state, note: 'x' }), JSON.stringify({ ...state, stateSha256: 'A'.repeat(64) }), JSON.stringify({ ...state, objects: [{ name: 'x' }] })]) expect(readAnswer(bad, stateSchema, 1_000)).toEqual({ ok: false, why: 'MALFORMED' });
    const applied = { changes: [], wrote: [{ path: '../x.txt', sha256: HASH }], outputs: [], stateSha256: HASH };
    expect(appliedSchema.safeParse(applied).success).toBe(false); // a path that leaves the project is no answer
    expect(appliedSchema.safeParse({ ...applied, wrote: [], changes: Array.from({ length: CHANGES_MAX + 1 }, () => difference) }).success).toBe(false);
});

describe('a command before it is sent', () => {
    const check: Command = { id: 'project.check', version: 1, args: {}, plan: null };
    it('its hash moves with every part of it, and not with the order of its members', () => {
        const a = commandSha256(check);
        expect(commandSha256({ plan: null, args: {}, version: 1, id: 'project.check' } as Command)).toBe(a);
        const parts = [{ ...check, id: 'x' }, { ...check, version: 2 }, { ...check, args: { a: 1 } }, { ...check, plan: { path: 'p.json', sha256: HASH } }] as Command[];
        expect(new Set([a, ...parts.map(commandSha256)]).size).toBe(5);
        expect(JSON.parse(planText(check))).toEqual({ id: 'project.check', version: 1, args: {} });
    });
    it('an engine that has to be started makes a look a BUILD, which needs a plan; Blender does not', () => {
        expect(checkCommand(COMMANDS, 'UNITY', check)).toMatchObject({ ok: true, value: { effects: ['READ'] } });
        expect(checkCommand(COMMANDS, 'UNITY', check, true)).toMatchObject({ ok: false, error: { code: 'INVALID_ARGS', detail: 'PLAN' } });
        expect(checkCommand(COMMANDS, 'UNITY', { ...check, plan: { path: 'p.json', sha256: HASH } } as Command, true)).toMatchObject({ ok: true, value: { effects: ['READ', 'BUILD'] } });
        expect(checkCommand(COMMANDS, 'BLENDER', check, true)).toMatchObject({ ok: true, value: { effects: ['READ'] } });
    });
    it('a call id is a name a folder can have', () => {
        expect(isCallId('call-000001')).toBe(true);
        for (const bad of ['', 'short', '../../../../x', 'a/b/c/d/e/f', 'x'.repeat(65)]) expect(isCallId(bad)).toBe(false);
    });
    it("a capability's text holds every member but the mac", () => {
        const cap = { callId: 'c', instanceId: 'i', commandSha256: HASH, stateSha256: HASH, checkpointId: null, effects: ['READ' as const], writes: [], expiresAt: 'x', mac: 'secret' };
        expect(Object.keys(JSON.parse(capabilityText(cap))).sort()).toEqual(Object.keys(cap).filter((k) => k !== 'mac').sort());
        expect(capabilityText(cap)).not.toContain('secret');
        expect(sha256Of(capabilityText({ ...cap, checkpointId: 'x' }))).not.toBe(sha256Of(capabilityText(cap)));
    });
});

it('the contract, the effects and the catalogue import nothing of Node, so a page may read them', () => {
    const seen = new Set<string>();
    const queue = ['contract', 'effects', 'catalogue'].map((n) => path.join(REPO_ROOT, `src/lib/tools/${n}.ts`));
    const outside = new Set<string>();
    while (queue.length > 0) {
        const file = queue.pop()!;
        if (seen.has(file)) continue;
        seen.add(file);
        for (const specifier of bundledSpecifiers(readFileSync(file, 'utf8'))) {
            const found = resolveSpecifier(specifier, file);
            if (found) queue.push(found);
            else outside.add(specifier);
        }
    }
    expect([...outside]).toEqual(['zod']);
});
