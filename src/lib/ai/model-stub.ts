/**
 * THE STUBBED MODEL (Phase 2.4) — a deterministic stand-in for Anthropic's
 * Messages API, for a server that must run the interview end to end with no
 * provider: the E2E run of a whole session (`tests/e2e/interview-session.spec.ts`)
 * and a developer's machine without a key.
 *
 * ═══ WHAT IT IS, AND WHAT IT IS NOT ═══
 *
 * It is a `fetch`. `clientForRun` (`./providers/anthropic.ts`, still the one file that
 * loads the SDK) hands it to the SDK in place of the network when
 * `AI_MODEL_STUB=1`, exactly where tests hand their fake (`ClientOptions.fetch`).
 * So everything above the wire runs for real: the request builder and its
 * fence, the guard, the messages-only middleware (which still refuses anything
 * but a Messages call to the pinned origin), the SDK's stream parser, the
 * output validation, the spend ceiling and the `AiCallLog` record. Nothing
 * leaves the process.
 *
 * It is NOT a production mode. `stubModelProblems` (below; asked by the
 * start-up check, `src/lib/startup-checks.ts`, on the web tier and the worker)
 * refuses a production process that sets it unless that process is plainly
 * a local test server: `APP_URL` and `NEXTAUTH_URL` both set to a loopback
 * address, and no `ANTHROPIC_API_KEY` beside it. A real deployment has a
 * public `APP_URL`, so it cannot run with the stub on; and a stub can never
 * stand in for a configured provider. Every start with it on logs a WARN.
 * The LOCAL edition (10.3, D70) is always on loopback, so there the address
 * proves nothing: it runs the stub only in its own test lane, whatever NODE_ENV
 * says. Both rules are `isTestServer`'s (`src/lib/edition.ts`).
 *
 * ═══ HOW IT ANSWERS ═══
 *
 * It reads the request the SDK sent, as the tests' fake does
 * (`tests/helpers/fake-question-model.ts`): the fenced `targets.N` blocks of
 * the user turn and the question kinds the system prompt allows, and words one
 * plain, neutral question per allowed target (a recommendation on a pick, so
 * "accept the suggestion" has something to accept; on an open question, when
 * recommendations are offered and the element's block carries a `summary`, the
 * summary's first sentence verbatim, resting on it — issue #102, the premise
 * session's concept). It invents no story
 * content: every question asks about the field by the field's own key. A
 * `previous-wording` block (a rephrase) gets the same target asked another
 * way, in another kind where the dial allows one. A request it cannot read is
 * answered with no question at all, which the engine treats as an empty
 * answer, never as content. A RECONCILE request (Phase 2.5) is answered by
 * `stubReconcileAnswer`: an ADD of the author's own words into each empty
 * field an answer targeted, NO_CHANGE everywhere else, nothing invented.
 * The RESEARCH agent's requests (Phase 2.6) are answered from a fake web, with
 * no network: a gather turn runs one web search and one fetch of a page built
 * from the brief's question alone (`stubWebPage`), streamed as the server
 * tools' own blocks; the findings call quotes each source's first sentence;
 * the fit call proposes that claim for the first empty field of the first
 * scope element. The product's validation still judges every word.
 */
import type { AiEnvRecord } from './config';
import { isTestServer, testServerRule, type EditionVariables } from '@/lib/edition';
import { isLoopbackUrl } from '@/lib/http/loopback';

/** How long the stub takes to answer (ms): long enough for a stream to show its progress, short enough for a test. */
export const STUB_LATENCY_MS = 250;

/**
 * The most `AI_MODEL_STUB_LATENCY_MS` may name (Phase 7.H-b): two minutes, past any real model call's answer. The
 * load test (`npm run load:http`, docs/operations/load-test.md) sets a real model's latency so a streamed round holds
 * its stream slot as long as a real one does; at the default 250 ms a round is over before the next author's starts,
 * and stream capacity is never met.
 */
export const STUB_LATENCY_MAX_MS = 120_000;

type Kind = 'OPEN' | 'CHOICE' | 'EITHER_OR' | 'SCENARIO' | 'SCALE';
const KIND_ORDER: readonly Kind[] = ['CHOICE', 'OPEN', 'SCALE', 'EITHER_OR', 'SCENARIO'];

const present = (v: string | undefined): v is string => typeof v === 'string' && v.trim() !== '';

/** Is the stubbed model switched on? Only the exact value `1`. */
export function stubModelEnabled(e: Pick<AiEnvRecord, 'AI_MODEL_STUB'>): boolean {
    return e.AI_MODEL_STUB?.trim() === '1';
}

export { isLoopbackUrl };

/**
 * THE STUB, ON A TEST SERVER ONLY (decision D13, 2026-11-20; `isTestServer`):
 * the stubbed model is switched on, no provider key sits beside it, and this
 * is a test server. In an online production build that means `APP_URL` and
 * `NEXTAUTH_URL` are BOTH loopback addresses, never a real deployment (whose
 * public `APP_URL` every link is built from); in the local edition, its own
 * test lane and nothing else. It is the
 * only production configuration the stub may run in (`stubModelProblems`
 * refuses every other), and the only one in which the pack mount gate also
 * accepts structural evaluation records (`packRecordModeOf`,
 * `src/lib/interview/pack-records-config.ts`), so the stub E2E server can run
 * interviews against the production build. Pure.
 */
export function loopbackStubMode(e: Pick<AiEnvRecord, 'NODE_ENV' | 'AI_MODEL_STUB' | 'ANTHROPIC_API_KEY' | 'APP_URL' | 'NEXTAUTH_URL' | keyof EditionVariables>): boolean {
    return stubModelEnabled(e) && !present(e.ANTHROPIC_API_KEY) && isTestServer(e);
}

/**
 * THE one reading of `AI_MODEL_STUB_LATENCY_MS`: trimmed, whole milliseconds from 0 to `STUB_LATENCY_MAX_MS`.
 * `undefined` when unset or blank, `null` when set to anything else. The reader and the start-up check both use it,
 * and the env module leaves the value's form to it, so the three cannot disagree.
 */
export function parseStubLatencyMs(raw: string | undefined): number | null | undefined {
    const value = raw?.trim();
    if (!value) return undefined;
    if (!/^\d{1,6}$/.test(value)) return null;
    const ms = Number(value);
    return ms <= STUB_LATENCY_MAX_MS ? ms : null;
}

/**
 * How long the stub waits before it answers: `AI_MODEL_STUB_LATENCY_MS` read by `parseStubLatencyMs`, else
 * `STUB_LATENCY_MS`. Read only where the stub answers; `stubModelProblems` refuses, while the stub is on, a value it
 * would not read, so a typo never silently means the default.
 */
export function stubLatencyMs(e: Pick<AiEnvRecord, 'AI_MODEL_STUB_LATENCY_MS'>): number {
    return parseStubLatencyMs(e.AI_MODEL_STUB_LATENCY_MS) ?? STUB_LATENCY_MS;
}

/**
 * Why this environment may not run the stub. Empty when it may (or when it is
 * off). It needs a test server (`isTestServer`: in an online production, one
 * that is plainly local); anywhere, it never sits beside a provider key.
 */
export function stubModelProblems(e: AiEnvRecord): string[] {
    const raw = e.AI_MODEL_STUB;
    if (!present(raw) || raw.trim() === '0') return [];
    if (raw.trim() !== '1') return ['AI_MODEL_STUB must be 1 or unset.'];
    // The latency is the stub's own setting: judged only while the stub answers, by the reader's own parse.
    const problems: string[] =
        parseStubLatencyMs(e.AI_MODEL_STUB_LATENCY_MS) === null
            ? [`AI_MODEL_STUB_LATENCY_MS must be a whole number of milliseconds from 0 to ${STUB_LATENCY_MAX_MS}, or unset.`]
            : [];
    if (present(e.ANTHROPIC_API_KEY)) {
        problems.push('AI_MODEL_STUB=1 is set beside ANTHROPIC_API_KEY: the stubbed model never stands in for a configured provider. Unset one.');
    }
    if (!isTestServer(e)) {
        problems.push(`AI_MODEL_STUB=1 answers every model call with canned questions, for a test server only: ${testServerRule(e)}. Unset AI_MODEL_STUB.`);
    }
    return problems;
}

// ─── The answer ─────────────────────────────────────────────────────

interface Targets {
    elementId: string;
    allowed_targets: string[];
    /** The targets that take an OPEN question only (12.3), by key. */
    open_only?: Record<string, unknown>;
}

function textOf(content: unknown): string {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) return content.map((b) => (b && typeof b === 'object' && 'text' in b ? String((b as { text: unknown }).text) : '')).join('\n');
    return '';
}

/** The fenced data blocks of the request's first user turn, by label. */
function fencedBlocks(body: Record<string, unknown>): Map<string, string> {
    const messages = Array.isArray(body.messages) ? (body.messages as Array<{ role?: unknown; content?: unknown }>) : [];
    const user = textOf(messages.find((m) => m.role === 'user')?.content);
    const out = new Map<string, string>();
    for (const m of user.matchAll(/<author_data_([0-9a-f]{32}) label="([^"]+)">\n([\s\S]*?)\n<\/author_data_\1>/g)) out.set(m[2], m[3]);
    return out;
}

/** A small, stable number from a string (which kind a field's question takes). */
function spread(s: string): number {
    let h = 0;
    for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return h;
}

function words(fieldKey: string): string {
    return fieldKey.split('_').join(' ');
}

/** The open recommendation the stub offers: the element summary's first sentence, word for word, when it is short enough to take as one answer. */
const STUB_SUMMARY_RECOMMENDATION_MAX = 280;

function summaryRecommendation(summary: string | null): Record<string, unknown> {
    const first = summary?.split(/(?<=[.!?])\s+|\n+/)[0]?.trim() ?? '';
    if (first === '' || first.length > STUB_SUMMARY_RECOMMENDATION_MAX) return {};
    return { recommendedAnswer: first, recommendationBasis: { fieldKeys: [], answerIds: [], summary: true } };
}

function question(elementId: string, fieldKey: string, kind: Kind, rephrase: boolean, summary: string | null = null): Record<string, unknown> {
    const w = words(fieldKey);
    const base = { elementId, targetsFieldKeys: [fieldKey], mode: 'FRONTIER', kind, rationale: `Asks for the ${w}.` };
    const lead = rephrase ? 'Seen from a reader’s side, ' : '';
    switch (kind) {
        case 'OPEN':
            return { ...base, text: rephrase ? `${lead}how would you sum up the ${w} in a sentence or two?` : `What matters most about the ${w}, in your own words?`, ...summaryRecommendation(summary) };
        case 'SCENARIO':
            return { ...base, text: rephrase ? `${lead}picture a scene that turns on the ${w}: what does it show?` : `Imagine a scene where the ${w} is tested: what happens there?`, ...summaryRecommendation(summary) };
        case 'SCALE':
            return {
                ...base,
                text: rephrase ? `${lead}how loudly should the ${w} come through?` : `How strongly does the ${w} weigh on this?`,
                scaleLabels: { low: 'barely', high: 'completely' },
                recommendedAnswer: 3,
                recommendationBasis: { fieldKeys: [], answerIds: [] },
            };
        case 'EITHER_OR': {
            const options = [`The ${w} stays hidden`, `The ${w} is out in the open`];
            return { ...base, text: rephrase ? `${lead}is the ${w} kept quiet or shown?` : `Which way does the ${w} go?`, options, recommendedAnswer: options[0], recommendationBasis: { fieldKeys: [], answerIds: [] } };
        }
        case 'CHOICE': {
            const options = [`The ${w} is settled early`, `The ${w} shifts midway`, `The ${w} is revealed late`];
            return {
                ...base,
                text: rephrase ? `${lead}when does the ${w} come into focus?` : `How does the ${w} take shape?`,
                options,
                recommendedAnswer: options[1],
                recommendationBasis: { fieldKeys: [], answerIds: [] },
            };
        }
    }
}

/** The stub's structured answer to one Messages request body. Pure. */
export function stubAnswer(body: Record<string, unknown>): { questions: Array<Record<string, unknown>>; declined: [] } {
    const system = textOf(body.system);
    const allowed = (/Use only these question kinds: ([A-Z_, ]+)\./.exec(system)?.[1].split(', ') ?? []) as Kind[];
    const kinds = KIND_ORDER.filter((k) => allowed.includes(k));
    if (kinds.length === 0) return { questions: [], declined: [] };
    const blocks = fencedBlocks(body);
    let previousKind: string | null = null;
    const previous = blocks.get('previous-wording');
    if (previous !== undefined) {
        try {
            previousKind = String((JSON.parse(previous) as { kind?: unknown }).kind ?? '');
        } catch {
            return { questions: [], declined: [] };
        }
    }
    // Issue #102: each element block's summary, by element id, when the request offers recommendations at all.
    const recommends = /Offer a recommended answer/.test(system);
    const summaries = new Map<string, string>();
    for (const [label, text] of blocks) {
        if (!recommends || !label.startsWith('element.')) continue;
        try {
            const e = JSON.parse(text) as { elementId?: unknown; summary?: unknown };
            if (typeof e.elementId === 'string' && typeof e.summary === 'string') summaries.set(e.elementId, e.summary);
        } catch {
            // An unreadable block carries no summary.
        }
    }
    const questions: Array<Record<string, unknown>> = [];
    for (const [label, text] of blocks) {
        if (!label.startsWith('targets.')) continue;
        let t: Targets;
        try {
            t = JSON.parse(text) as Targets;
        } catch {
            continue;
        }
        for (const key of Array.isArray(t.allowed_targets) ? t.allowed_targets : []) {
            let kind = kinds[spread(key) % kinds.length];
            if (previousKind !== null) kind = kinds.find((k) => k !== previousKind) ?? kind;
            if (t.open_only && Object.hasOwn(t.open_only, key)) kind = 'OPEN';
            questions.push(question(t.elementId, key, kind, previousKind !== null, summaries.get(t.elementId) ?? null));
        }
    }
    return { questions: questions.slice(0, 12), declined: [] };
}

// ─── The reconcile step (Phase 2.5) ─────────────────────────────────

interface StubScopeElement {
    elementId?: unknown;
    scope_field_keys?: unknown;
    fields?: Array<{ key?: unknown; type?: unknown }>;
    stored_values?: Record<string, unknown>;
}

interface StubAnswer {
    answerId?: unknown;
    elementId?: unknown;
    targetsFieldKeys?: unknown;
    status?: unknown;
    answer?: unknown;
}

/**
 * The stub's answer to a RECONCILE request (Phase 2.5: `element.N` blocks
 * with `scope_field_keys`, and an `answers` block). Conservative and
 * deterministic: an EMPTY scope field that an ANSWERED answer targeted gets
 * an ADD of that answer's own words (a list one item, a scale the answer's
 * number), citing it; every other field NO_CHANGE; no new element. It never
 * updates or removes and invents nothing — the product's validation still
 * judges every word. Pure.
 *
 * Phase 3.3 (D24), so the canvas E2E can walk a proposal to a ghost and back:
 * a request offering `relation-ends` (a selection) proposes ONE `related_to`
 * link between its first two ends, its nature the first answer's own words,
 * citing every answer; a request with a `slot` (between two beats) proposes
 * the slot's new element, named by the first four words of the first answer
 * about it, and a `causes` link from the earlier neighbour to it and from it to
 * the later one, each in an answer's own words. Validation judges all of it.
 * A later round about the beat already proposed (Phase 3.H: its block names
 * `proposed_as`, and no slot is sent) gets only the ADDs above.
 */
export function stubReconcileAnswer(body: Record<string, unknown>): { operations: Array<Record<string, unknown>>; newElements: Array<Record<string, unknown>>; newRelations: Array<Record<string, unknown>> } | null {
    const blocks = fencedBlocks(body);
    const answersText = blocks.get('answers');
    if (answersText === undefined) return null;
    let answers: StubAnswer[];
    try {
        answers = JSON.parse(answersText) as StubAnswer[];
    } catch {
        return { operations: [], newElements: [], newRelations: [] };
    }
    const operations: Array<Record<string, unknown>> = [];
    for (const [label, text] of blocks) {
        if (!label.startsWith('element.')) continue;
        let e: StubScopeElement;
        try {
            e = JSON.parse(text) as StubScopeElement;
        } catch {
            continue;
        }
        const keys = Array.isArray(e.scope_field_keys) ? e.scope_field_keys.filter((k): k is string => typeof k === 'string') : [];
        for (const key of keys) {
            const type = e.fields?.find((f) => f.key === key)?.type;
            const stored = e.stored_values?.[key];
            const source = answers.find(
                (a) => a.status === 'ANSWERED' && a.elementId === e.elementId && Array.isArray(a.targetsFieldKeys) && a.targetsFieldKeys.includes(key) && (typeof a.answer === 'string' || typeof a.answer === 'number'),
            );
            const reply = source?.answer;
            let value: string | string[] | number | null = null;
            if (type === 'scale') value = typeof reply === 'number' ? reply : null;
            else if (type === 'list') value = typeof reply === 'string' ? [reply] : null;
            // 12.3: reconcile proposes no figure and no condition, so the stub answers NO_CHANGE for one, as for a choice.
            else if (type !== 'choice' && type !== 'number' && type !== 'condition') value = typeof reply === 'string' ? reply : typeof reply === 'number' ? String(reply) : null;
            if (stored === null && value !== null && source) operations.push({ elementId: e.elementId, fieldKey: key, op: 'ADD', value, cites: [source.answerId] });
            else operations.push({ elementId: e.elementId, fieldKey: key, op: 'NO_CHANGE', value: null, cites: [] });
        }
    }
    const answered = answers.filter((a): a is StubAnswer & { answerId: string; answer: string } => a.status === 'ANSWERED' && typeof a.answerId === 'string' && typeof a.answer === 'string' && a.answer.trim() !== '');
    const newElements: Array<Record<string, unknown>> = [];
    const newRelations: Array<Record<string, unknown>> = [];
    let ends: Array<{ elementId?: unknown }> = [];
    try {
        ends = JSON.parse(blocks.get('relation-ends') ?? '[]') as Array<{ elementId?: unknown }>;
    } catch {
        ends = [];
    }
    // A later round of "What happens between these?" (Phase 3.H): the beat is already proposed, so its fields are the
    // operations above (further fields of that beat), and the neighbours get no link of their own.
    const aboutProposedBeat = [...blocks].some(([label, text]) => label.startsWith('element.') && text.includes('"proposed_as"'));
    let slot: { kind?: unknown } | null = null;
    try {
        slot = blocks.has('slot') ? (JSON.parse(blocks.get('slot')!) as { kind?: unknown }) : null;
    } catch {
        slot = null;
    }
    if (slot && typeof slot.kind === 'string' && ends.length >= 2) {
        const about = answered.find((a) => a.elementId === 'pending-element') ?? answered[0];
        if (about) {
            const name = about.answer.split(/\s+/).slice(0, 4).join(' ').replace(/[.,;:!?]+$/, '');
            newElements.push({ kind: slot.kind, name, summary: null, fillsSlot: true, cites: [about.answerId] });
            const words = (i: number) => answered[Math.min(i, answered.length - 1)];
            newRelations.push({ fromElementId: ends[0].elementId, toElementId: 'new.1', type: 'causes', note: null, fields: [{ key: 'mechanism', value: words(1).answer }], cites: [words(1).answerId] });
            newRelations.push({ fromElementId: 'new.1', toElementId: ends[1].elementId, type: 'causes', note: null, fields: [{ key: 'mechanism', value: words(2).answer }], cites: [words(2).answerId] });
        }
    } else if (ends.length < 2 && !aboutProposedBeat) {
        // Phase 4.2: an answer naming "a stranger named <Name>" proposes that character, citing it (what a real model
        // proposes under newElements), so a new element's first version can cite an answer about another element.
        for (const a of answered) {
            const name = /\ba stranger named ([A-Z][a-z]{1,30})\b/.exec(a.answer)?.[1];
            if (name && newElements.length < 3 && !newElements.some((n) => n.name === name)) newElements.push({ kind: 'CHARACTER', name, summary: null, fillsSlot: false, cites: [a.answerId] });
        }
    }
    if (!(slot && typeof slot.kind === 'string') && ends.length >= 2 && answered.length > 0 && !aboutProposedBeat) {
        newRelations.push({
            fromElementId: ends[0].elementId,
            toElementId: ends[1].elementId,
            type: 'related_to',
            note: null,
            fields: [{ key: 'nature', value: answered[0].answer }],
            cites: answered.map((a) => a.answerId),
        });
    }
    return { operations: operations.slice(0, 40), newElements, newRelations };
}

// ─── The research agent (Phase 2.6) ────────────────────────────────

/** The stub's fake web: one page per question, under a reserved `.example` name, its text built from the question alone. */
export const STUB_WEB_ORIGIN = 'https://research.stub.example';

function stubTopic(question: string): string {
    return question.replace(/[?!.]+\s*$/, '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'the topic';
}

/** The page the stub's web holds for a question (deterministic; no network). */
export function stubWebPage(question: string): { url: string; title: string; text: string } {
    const topic = stubTopic(question);
    const slug = topic.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'topic';
    return {
        url: `${STUB_WEB_ORIGIN}/${slug}`,
        title: `Notes on ${topic}`,
        text: `Historical records describe ${topic} in careful detail. Archives hold several firsthand accounts of ${topic}. Scholars agree on the main facts about ${topic}.`,
    };
}

/**
 * The stub's answer to a research GATHER request (the web tools offered): one
 * web search for the brief's question, its one hit fetched — both server tool
 * blocks and their results, as the Messages API streams them — then a short
 * closing text. Built from the brief's question block alone.
 */
function stubGatherEvents(body: Record<string, unknown>, model: string): Array<Record<string, unknown>> | null {
    const tools = Array.isArray(body.tools) ? (body.tools as Array<{ type?: unknown }>) : [];
    if (!tools.some((t) => t.type === 'web_search_20260209')) return null;
    const question = fencedBlocks(body).get('brief.question') ?? '';
    const page = stubWebPage(question);
    const query = stubTopic(question).split(' ').slice(0, 8).join(' ');
    const usage = { input_tokens: 2_000, output_tokens: 1 };
    return [
        { type: 'message_start', message: { id: 'msg_stub_gather', type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage } },
        { type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 'srvtoolu_stub_1', name: 'web_search', input: {} } },
        { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ query }) } },
        { type: 'content_block_stop', index: 0 },
        {
            type: 'content_block_start',
            index: 1,
            content_block: { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_stub_1', content: [{ type: 'web_search_result', url: page.url, title: page.title, encrypted_content: 'stub', page_age: null }] },
        },
        { type: 'content_block_stop', index: 1 },
        { type: 'content_block_start', index: 2, content_block: { type: 'server_tool_use', id: 'srvtoolu_stub_2', name: 'web_fetch', input: {} } },
        { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ url: page.url }) } },
        { type: 'content_block_stop', index: 2 },
        {
            type: 'content_block_start',
            index: 3,
            content_block: {
                type: 'web_fetch_tool_result',
                tool_use_id: 'srvtoolu_stub_2',
                content: { type: 'web_fetch_result', url: page.url, retrieved_at: '2026-11-20T00:00:00Z', content: { type: 'document', source: { type: 'text', media_type: 'text/plain', data: page.text }, title: page.title, citations: null } },
            },
        },
        { type: 'content_block_stop', index: 3 },
        { type: 'content_block_start', index: 4, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 4, delta: { type: 'text_delta', text: `Read ${page.title}.` } },
        { type: 'content_block_stop', index: 4 },
        { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 60, server_tool_use: { web_search_requests: 1, web_fetch_requests: 1 } } },
        { type: 'message_stop' },
    ];
}

/** The stub's FINDINGS answer: each source's first sentence as a claim, quoted verbatim from it. Pure. */
export function stubFindingsAnswer(body: Record<string, unknown>): { findings: Array<Record<string, unknown>> } | null {
    const blocks = [...fencedBlocks(body)].filter(([label]) => label.startsWith('source.'));
    if (blocks.length === 0) return null;
    const findings: Array<Record<string, unknown>> = [];
    for (const [, text] of blocks) {
        let source: { ref?: unknown; text?: unknown };
        try {
            source = JSON.parse(text) as { ref?: unknown; text?: unknown };
        } catch {
            continue;
        }
        if (typeof source.ref !== 'string' || typeof source.text !== 'string') continue;
        const sentences = source.text.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => x.length >= 20);
        if (sentences.length === 0) continue;
        findings.push({ claim: sentences[0], summary: sentences.slice(0, 2).join(' '), confidence: 'MEDIUM', citations: [{ ref: source.ref, quote: sentences[0] }] });
    }
    return { findings: findings.slice(0, 3) };
}

/** The stub's FIT answer: the first finding as an ADD into the first empty text, rich-text or list field of the first scope element. Pure. */
export function stubFitAnswer(body: Record<string, unknown>): { proposals: Array<Record<string, unknown>>; noFit: Array<Record<string, unknown>> } | null {
    const blocks = fencedBlocks(body);
    const findings = [...blocks].filter(([label]) => label.startsWith('finding.')).map(([, t]) => {
        try {
            return JSON.parse(t) as { ref?: string; claim?: string };
        } catch {
            return {};
        }
    });
    if (findings.length === 0) return null;
    const first = findings[0];
    for (const [label, text] of blocks) {
        if (!label.startsWith('element.')) continue;
        let e: { elementId?: string; role?: string; fields?: Array<{ key?: string; type?: string }>; stored_values?: Record<string, unknown> };
        try {
            e = JSON.parse(text) as typeof e;
        } catch {
            continue;
        }
        if (e.role !== 'scope' || !e.elementId) continue;
        const field = (e.fields ?? []).find((f) => (f.type === 'text' || f.type === 'richtext' || f.type === 'list') && f.key && !(f.key in (e.stored_values ?? {})));
        if (!field || !first.claim || !first.ref) continue;
        return {
            proposals: [{ op: 'ADD', elementId: e.elementId, fieldKey: field.key, value: field.type === 'list' ? [first.claim] : first.claim, newKind: null, newName: null, newSummary: null, rationale: 'The finding bears on this entry.', cites: [first.ref], sceneRef: null }],
            noFit: [],
        };
    }
    return { proposals: [], noFit: findings.filter((f) => f.ref).map((f) => ({ finding: f.ref, reason: 'No entry in scope has an empty field it fits.' })) };
}

const STUB_NOT_SUBJECTS: ReadonlySet<string> = new Set(['She', 'He', 'It', 'They', 'The', 'A', 'An', 'In', 'On', 'At', 'But', 'And', 'Then', 'When', 'Every', 'This', 'That', 'There']);

/**
 * The stub's FACT EXTRACTION answer (Phase 4.0): each sentence of the passage
 * that opens with a name (a capitalised word that is not a pronoun or an
 * article) is one fact about that name, quoted whole — WANT when the sentence
 * says the name wants something, OTHER otherwise. Pure.
 */
export function stubFactsAnswer(body: Record<string, unknown>): { facts: Array<Record<string, unknown>> } | null {
    const passage = fencedBlocks(body).get('passage.text');
    if (passage === undefined) return null;
    const facts: Array<Record<string, unknown>> = [];
    for (const sentence of passage.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim())) {
        if (sentence.length < 20 || facts.length >= 6) continue;
        const subject = /^[A-Z][a-z]+(?: [A-Z][a-z]+)?/.exec(sentence)?.[0];
        if (!subject || STUB_NOT_SUBJECTS.has(subject.split(' ')[0])) continue;
        const wants = /\bwants?\b/.test(sentence);
        facts.push({ subject, predicate: wants ? 'WANT' : 'OTHER', object: '', statement: sentence, quote: sentence, storyTimeFrom: '', storyTimeTo: '' });
    }
    return { facts };
}

/**
 * The stub's BIBLE FACT answer (Phase 4.1, D27): each sentence of the entry's
 * changed lines (after the "Label: " prefix) that opens with one of the entry's
 * subjects is one fact about it, quoted whole — AGE when it says the subject is
 * so many years old, WANT when it says the subject wants something, OTHER
 * otherwise — contradicting nothing. Pure. Phase 4.2
 * (D28): a sentence in which the subject swears, vows or promises to do
 * something is also a PROMISE thread, titled and quoted with the sentence.
 */
export function stubBibleFactsAnswer(body: Record<string, unknown>): { facts: Array<Record<string, unknown>>; threads: Array<Record<string, unknown>> } | null {
    const blocks = fencedBlocks(body);
    const entry = blocks.get('entry.text');
    const subjects = blocks.get('entry.subjects');
    if (entry === undefined || subjects === undefined) return null;
    const names = subjects.split('\n').map((n) => n.trim()).filter((n) => n !== '');
    const facts: Array<Record<string, unknown>> = [];
    const threads: Array<Record<string, unknown>> = [];
    for (const line of entry.split('\n')) {
        const value = line.replace(/^[^:]{1,40}:\s*/, '');
        for (const sentence of value.split(/(?<=[.!?])\s+/).map((x) => x.trim())) {
            if (sentence.length < 20 || facts.length >= 6) continue;
            const subject = names.find((n) => sentence.startsWith(n));
            if (!subject) continue;
            const wants = /\bwants?\b/.test(sentence);
            // Phase 4.2: "<subject> is <n> years old" is an AGE, so two entries' ages can contradict by rule.
            const age = /\bis (\d{1,3}) years old\b/.exec(sentence)?.[1];
            facts.push({ subject, predicate: age ? 'AGE' : wants ? 'WANT' : 'OTHER', object: age ? `${age} years old` : '', statement: sentence, quote: sentence, storyTimeFrom: '', storyTimeTo: '', contradicts: [] });
            if (/\b(?:swears|vows|promises) to\b/.test(sentence) && threads.length < 3) threads.push({ kind: 'PROMISE', title: sentence.replace(/[.!?]$/, ''), quote: sentence, paysOff: 0 });
        }
    }
    return { facts, threads };
}

/**
 * The stub's DEEP CONTINUITY answer (Phase 4.2, D28): two lines of the "facts"
 * block about the same subject with the same AGE, OCCUPATION or LOCATION
 * predicate whose statements differ are one contradiction (VALUE, or
 * WHEREABOUTS for a location). Pure.
 */
export function stubContinuityAnswer(body: Record<string, unknown>): { contradictions: Array<Record<string, unknown>> } | null {
    const facts = fencedBlocks(body).get('facts');
    if (facts === undefined) return null;
    const lines = facts.split('\n').map((l) => /^(\d+)\. \[([A-Z_]+)\] ([^:]{1,120}): (.+)$/.exec(l)).filter((m): m is RegExpExecArray => m !== null);
    const contradictions: Array<Record<string, unknown>> = [];
    for (let i = 0; i < lines.length; i++) {
        for (let j = i + 1; j < lines.length; j++) {
            const [a, b] = [lines[i], lines[j]];
            if (a[2] !== b[2] || a[3] !== b[3] || !['AGE', 'OCCUPATION', 'LOCATION'].includes(a[2]) || a[4] === b[4]) continue;
            if (contradictions.length < 10) contradictions.push({ first: Number(a[1]), second: Number(b[1]), kind: a[2] === 'LOCATION' ? 'WHEREABOUTS' : 'VALUE' });
        }
    }
    return { contradictions };
}

/**
 * The stub's STRESS TEST answer (Phase 4.3, D29): one weak point for each of the
 * first two lines of the "elements" block, each a single question citing that
 * line's tag. It names nobody, so it never invents a name. Pure.
 */
export function stubStressTestAnswer(body: Record<string, unknown>): { weakPoints: Array<Record<string, unknown>> } | null {
    const blocks = fencedBlocks(body);
    const elements = blocks.get('elements');
    if (elements === undefined || !blocks.has('book')) return null;
    const tags = elements
        .split('\n')
        .map((l) => /^(E[1-9][0-9]{0,2})\. /.exec(l)?.[1])
        .filter((t): t is string => t !== undefined)
        .slice(0, 2);
    return {
        weakPoints: tags.map((tag, i) => ({
            kind: i === 0 ? 'UNMOTIVATED_TURN' : 'COSTLESS_PROTAGONIST',
            title: i === 0 ? 'A choice with no stated reason' : 'Nothing is lost along the way',
            questions: [i === 0 ? 'What does this one want badly enough to act on it?' : 'What does this one give up to get there?'],
            cites: [tag],
        })),
    };
}

/** The stub's GAP RANK answer (Phase 4.3, D29): the first three candidates in order, each reason naming its own field. Pure. */
export function stubGapRankAnswer(body: Record<string, unknown>): { picks: Array<Record<string, unknown>> } | null {
    const candidates = fencedBlocks(body).get('candidates');
    if (candidates === undefined) return null;
    const picks = candidates
        .split('\n')
        .map((l) => /^c(\d{1,2})\. [^›\n]{1,80} › ([^(\n]{1,80}) \(/.exec(l))
        .filter((m): m is RegExpExecArray => m !== null)
        .slice(0, 3)
        .map((m) => ({ candidate: Number(m[1]), reason: `Settling the ${m[2].trim().toLowerCase()} unblocks the most.`, cites: [Number(m[1])] }));
    return { picks };
}

/** The stub's TIE-BREAK answer (Phase 4.4, D30): the tied candidates in the order shown (a valid permutation, changing nothing). Pure. */
export function stubQuestionOrderAnswer(body: Record<string, unknown>): { order: number[] } | null {
    const tied = fencedBlocks(body).get('tied-candidates');
    if (tied === undefined) return null;
    const n = tied.split('\n').filter((l) => /^\d{1,2}\. /.test(l)).length;
    return { order: Array.from({ length: n }, (_, i) => i + 1) };
}

/** The stub's ROUNDS SUMMARY answer (Phase 4.3 compaction): one fixed sentence that quotes nothing. Pure. */
export function stubRoundsSummaryAnswer(body: Record<string, unknown>): { summary: string } | null {
    return fencedBlocks(body).has('earlier-rounds') ? { summary: 'The earlier rounds covered the chosen fields and left some open.' } : null;
}

/**
 * The stub's MATERIAL answer (Phase 6.3, D40): from each answer it was shown, its first sentence (a list answer:
 * each line), cited by the answer's tag — grounded by construction, so the draft keeps it. Pure.
 */
export function stubMaterialAnswer(body: Record<string, unknown>): { items: Array<Record<string, unknown>> } | null {
    const answers = fencedBlocks(body).get('material-answers');
    if (answers === undefined) return null;
    const items: Array<Record<string, unknown>> = [];
    for (const chunk of answers.split('\n\n')) {
        const newline = chunk.indexOf('\n');
        const head = newline === -1 ? chunk : chunk.slice(0, newline);
        const tag = /^(A[1-9][0-9]{0,2}) \(/.exec(head)?.[1];
        if (!tag || newline === -1) continue;
        const lines = chunk
            .slice(newline + 1)
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l !== '');
        const picked = lines.length > 1 ? lines.slice(0, 4) : lines.map((l) => (/^[^.!?]{1,400}[.!?]/.exec(l)?.[0] ?? l));
        for (const text of picked) items.push({ text, cites: [tag], newParagraph: false });
    }
    return { items: items.slice(0, 8) };
}

function sse(events: Array<Record<string, unknown>>): string {
    return events.map((e) => `event: ${String(e.type)}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}

/** The Messages API's streamed reply carrying `text`. */
function streamedMessage(model: string, text: string, usage: { input_tokens: number; output_tokens: number }): string {
    return sse([
        { type: 'message_start', message: { id: 'msg_stub', type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 1 } } },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
        { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: usage.output_tokens } },
        { type: 'message_stop' },
    ]);
}

function wait(ms: number, signal: AbortSignal | null | undefined): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason ?? new Error('aborted'));
        const timer = setTimeout(resolve, ms);
        signal?.addEventListener(
            'abort',
            () => {
                clearTimeout(timer);
                reject(signal.reason ?? new Error('aborted'));
            },
            { once: true },
        );
    });
}

/** THE stub, as the `fetch` the SDK is handed. Answers after `STUB_LATENCY_MS`; honours the request's abort. */
export function stubMessagesFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    return stubAnswerAfter(STUB_LATENCY_MS, init);
}

/** The stub answering after `latencyMs` (`stubLatencyMs`): what `clientForRun` hands the SDK. */
export function stubMessagesFetchWith(latencyMs: number): (input: string | URL | Request, init?: RequestInit) => Promise<Response> {
    return (_input, init) => stubAnswerAfter(latencyMs, init);
}

async function stubAnswerAfter(latencyMs: number, init?: RequestInit): Promise<Response> {
    await wait(latencyMs, init?.signal);
    let body: Record<string, unknown> = {};
    try {
        body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    } catch {
        body = {};
    }
    const model = typeof body.model === 'string' ? body.model : 'stub-model';
    const gather = stubGatherEvents(body, model);
    if (gather) return new Response(sse(gather), { status: 200, headers: { 'content-type': 'text/event-stream' } });
    const text = JSON.stringify(stubMaterialAnswer(body) ?? stubBibleFactsAnswer(body) ?? stubContinuityAnswer(body) ?? stubStressTestAnswer(body) ?? stubQuestionOrderAnswer(body) ?? stubGapRankAnswer(body) ?? stubRoundsSummaryAnswer(body) ?? stubFactsAnswer(body) ?? stubFindingsAnswer(body) ?? stubFitAnswer(body) ?? stubReconcileAnswer(body) ?? stubAnswer(body));
    return new Response(streamedMessage(model, text, { input_tokens: 1_500, output_tokens: Math.max(50, Math.ceil(text.length / 4)) }), {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
    });
}
