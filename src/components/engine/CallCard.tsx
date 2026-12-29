'use client';

/**
 * One step of a run (Phase 13.2, D77): what it is, what it would do to the project, and what became of it.
 *
 * WHAT THE AUTHOR SAYS YES TO IS ALL HERE: the effects, each thing that is new, changed or removed, every file, what
 * cannot be undone, and the command itself. A list longer than `ROWS_SHOWN` says how long it is and opens whole. Names
 * and paths are the tool's own text, so each goes through `shownText`.
 *
 * APPROVE IS NEVER THE FIRST BUTTON, nor the primary one, and nothing puts the focus on it. The one lasting yes there is
 * covers later builds of this run, and is a box that starts empty.
 */
import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { StatusBadge, type StatusBadgeVariant } from '@/components/ui/status-badge';
import { Heading } from '@/components/ui/typography';
import type { ToolCallView } from '@/lib/tools/api-client';
import { checkpointRefusedIn } from '@/lib/tools/checkpoint-view';
import { APPROVAL_LIFETIME_MS, mayHoldForRun } from '@/lib/tools/run-vocabulary';
import { shownText } from '@/lib/tools/shown-text';
import { useEngineWords } from './use-engine-words';
import { useCount, useFileSize } from './use-figures';
import { WhyRefused } from './WhyRefused';

export const ROWS_SHOWN = 50;
/** The command's own text: enough to read, never megabytes in one element. */
const COMMAND_SHOWN_MAX_CHARS = 50_000;
const APPROVAL_MINUTES = APPROVAL_LIFETIME_MS / 60_000;

/** What is kept of a read-back in a call's `result`: a tool's words, so every member is asked for. */
interface Kept {
    readBack: { checked: number; expected: number; differences: Array<{ where: string; fields: string[] }> } | null;
    orders: boolean;
}
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
function keptOf(result: unknown): Kept {
    const r = isObject(result) ? result : {};
    const back = isObject(r.readBack) ? r.readBack : null;
    return {
        readBack:
            back && typeof back.checked === 'number' && typeof back.expected === 'number'
                ? {
                      checked: back.checked,
                      expected: back.expected,
                      differences: (Array.isArray(back.differences) ? back.differences : []).filter(isObject).map((d) => ({ where: String(d.where), fields: Array.isArray(d.fields) ? d.fields.map(String) : [] })),
                  }
                : null,
        orders: Array.isArray(r.injectionRules) && r.injectionRules.length > 0,
    };
}

/** A list of the tool's own names, whole when asked. */
export function Rows({ title, rows, id }: { title: string; rows: readonly string[]; id: string }) {
    const t = useTranslations('game.engine.call');
    const [all, setAll] = useState(false);
    if (rows.length === 0) return null;
    return (
        <div className="space-y-tight">
            <p className="text-sm font-medium text-content-emphasis" id={id}>
                {title}
            </p>
            <ul aria-labelledby={id} className="list-disc space-y-tight break-words pl-5 text-sm text-content-default">
                {rows.slice(0, all ? rows.length : ROWS_SHOWN).map((row, i) => (
                    <li key={i}>{shownText(row)}</li>
                ))}
            </ul>
            {rows.length > ROWS_SHOWN && !all ? (
                <Button variant="ghost" onClick={() => setAll(true)}>
                    {t('showAll', { count: rows.length })}
                </Button>
            ) : null}
        </div>
    );
}

function Plan({ call }: { call: ToolCallView }) {
    const t = useTranslations('game.engine.call');
    const id = useId();
    const size = useFileSize();
    const n = useCount();
    const plan = call.dryRun;
    const rowsOf = (op: 'CREATE' | 'UPDATE' | 'REMOVE') =>
        (plan?.changes ?? []).filter((c) => c.op === op).map((c) => [c.where, c.fields.length > 0 ? `: ${c.fields.join(', ')}` : '', c.editedByHand ? ` (${t('byHand')})` : ''].join(''));
    const [created, changed, removed] = (['CREATE', 'UPDATE', 'REMOVE'] as const).map(rowsOf);
    const final = (['BUILD', 'NETWORK', 'DESTROY'] as const).filter((e) => call.effects.includes(e));
    const text = call.args ? shownText(JSON.stringify({ command: call.commandId, ...call.args }, null, 2)) : '';
    return (
        <div className="space-y-default">
            <Rows id={`${id}-effects`} title={t('effectsTitle')} rows={call.effects.map((e) => (t.has(`effects.${e}`) ? t(`effects.${e}`) : e))} />
            {plan ? (
                <>
                    <Rows id={`${id}-new`} title={t('new', { count: created.length })} rows={created} />
                    <Rows id={`${id}-changed`} title={t('changed', { count: changed.length })} rows={changed} />
                    <Rows id={`${id}-removed`} title={t('removed', { count: removed.length })} rows={removed} />
                    <Rows id={`${id}-files`} title={t('files', { count: plan.writes.length })} rows={plan.writes} />
                    {plan.changes.length === 0 && plan.writes.length === 0 ? <p className="text-sm text-content-muted">{t('nothing')}</p> : null}
                    {plan.truncated ? <p className="text-sm text-content-warning">{t('cut')}</p> : null}
                    {call.checkpoint ? <p className="text-sm text-content-default">{t('copy', { files: n(call.checkpoint.files), size: size(call.checkpoint.bytes), most: size(call.checkpoint.atMost) })}</p> : null}
                    <Rows id={`${id}-undo`} title={t('undoTitle')} rows={final.length > 0 ? final.map((e) => t(`undo.${e}`)) : [t('undo.NONE')]} />
                </>
            ) : null}
            {text ? (
                <details>
                    <summary className="cursor-pointer text-sm text-content-muted">{t('exact')}</summary>
                    <pre className="mt-tight max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-md bg-bg-subtle p-compact text-xs text-content-default" tabIndex={0} aria-label={t('exact')}>
                        {text.slice(0, COMMAND_SHOWN_MAX_CHARS)}
                    </pre>
                    {text.length > COMMAND_SHOWN_MAX_CHARS ? <p className="text-xs text-content-muted">{t('exactCut')}</p> : null}
                </details>
            ) : null}
        </div>
    );
}

const LOOK = (call: ToolCallView): boolean => call.effects.length === 1 && call.effects[0] === 'READ';
function stateOf(call: ToolCallView): { key: string; variant: StatusBadgeVariant } {
    if (call.done) return { key: 'done', variant: 'success' };
    if (call.status === 'EXECUTED') return LOOK(call) ? { key: 'looked', variant: 'neutral' } : { key: 'unconfirmed', variant: 'warning' };
    const variant = ({ PROPOSED: 'info', APPROVED: 'info', INTENDED: 'info', FAILED: 'error', PARTIAL: 'warning', UNKNOWN: 'warning' } as Partial<Record<string, StatusBadgeVariant>>)[call.status] ?? 'neutral';
    return { key: `statuses.${call.status}`, variant };
}

export interface CallCardProps {
    call: ToolCallView;
    /** The run waits for the author: this plan is theirs to decide. */
    deciding: boolean;
    busy: boolean;
    /** The project is being read back. */
    checking: boolean;
    onDecide: (call: ToolCallView, decision: 'APPROVED' | 'REFUSED', forRun: boolean) => void;
    onCheck: (call: ToolCallView) => void;
    onClose: (call: ToolCallView) => void;
}

export function CallCard({ call, deciding, busy, checking, onDecide, onCheck, onClose }: CallCardProps) {
    const t = useTranslations('game.engine.call');
    const words = useEngineWords();
    const [forRun, setForRun] = useState(false);
    const forRunId = useId();
    const state = stateOf(call);
    const { readBack, orders } = keptOf(call.result);
    const noCopy = checkpointRefusedIn(call.result);
    const canDecide = deciding && call.status === 'PROPOSED' && call.commandSha256 !== null && call.stateSha256 !== null;
    return (
        <Card className="space-y-default p-default" data-testid={`engine-call-${call.position}`}>
            <div className="flex flex-wrap items-center justify-between gap-tight">
                <Heading level={3} as="h4">{t('step', { position: call.position, command: words.command(call.commandId) })}</Heading>
                <StatusBadge variant={state.variant} data-testid="engine-call-status">
                    {t(state.key)}
                </StatusBadge>
            </div>
            {call.errorCode ? <p className="text-sm text-content-default">{words.error(call.errorCode)}</p> : null}
            {noCopy ? <WhyRefused refused={noCopy} /> : null}
            {call.detailLeftOut ? <p className="text-sm text-content-muted">{t('leftOut')}</p> : <Plan call={call} />}
            {readBack ? (
                <>
                    <p className="text-sm text-content-muted">{readBack.checked === 0 ? t('readBackNone') : t('readBack', { checked: readBack.checked, expected: readBack.expected })}</p>
                    <Rows id={`${forRunId}-diff`} title={t('differences')} rows={readBack.differences.map((d) => (d.fields.length > 0 ? `${d.where}: ${d.fields.join(', ')}` : d.where))} />
                </>
            ) : null}
            {orders ? <p className="text-sm text-content-warning">{t('orders')}</p> : null}
            {call.status === 'APPROVED' ? <p className="text-sm text-content-muted">{t('approved', { minutes: APPROVAL_MINUTES })}</p> : null}
            {canDecide ? (
                <div className="space-y-tight">
                    {mayHoldForRun(call.effects) ? (
                        <label htmlFor={forRunId} className="flex items-center gap-tight text-sm text-content-default">
                            <Checkbox id={forRunId} checked={forRun} onCheckedChange={(v) => setForRun(v === true)} disabled={busy} />
                            {t('forRun')}
                        </label>
                    ) : null}
                    <div className="flex flex-wrap gap-tight">
                        <Button variant="secondary" disabled={busy} onClick={() => onDecide(call, 'REFUSED', false)} id="engine-refuse">
                            {t('refuse')}
                        </Button>
                        <Button variant="secondary" disabled={busy} onClick={() => onDecide(call, 'APPROVED', forRun)} id="engine-approve">
                            {t('approve')}
                        </Button>
                    </div>
                    <p className="text-xs text-content-muted">{t('lapses', { minutes: APPROVAL_MINUTES })}</p>
                </div>
            ) : null}
            {call.needsLooking ? (
                <div className="space-y-tight">
                    <p className="text-sm text-content-default">{t('unknownHelp')}</p>
                    {checking ? <p className="text-sm text-content-muted">{t('checking')}</p> : readBack ? <p className="text-sm text-content-default">{t('checkedInconclusive')}</p> : null}
                    <div className="flex flex-wrap gap-tight">
                        <Button variant="secondary" disabled={busy || checking} onClick={() => onCheck(call)} id="engine-check">
                            {t('check')}
                        </Button>
                        <Button variant="secondary" disabled={busy} onClick={() => onClose(call)} id="engine-close-unknown">
                            {t('closeUnknown')}
                        </Button>
                    </div>
                </div>
            ) : call.status === 'UNKNOWN' ? (
                <p className="text-sm text-content-muted">{t('closed')}</p>
            ) : null}
        </Card>
    );
}
