'use client';

/**
 * ONE STUDY OF A GAME (Phase 17.2; D81): four tabs.
 *
 *   Play            start a sitting (the part played, how long, the day), then one question at a time: answer it in
 *                   your own words, with the game's own words and someone else's kept apart, and a picture pointed at
 *                   (never imported); skip it; stop.
 *   Notes           every note, each marked ("what does this note say happened?") or corrected (a new note naming the
 *                   old one); a note of what a guide or a review says, never fetched.
 *   What I found    the marks waiting for a decision; the kept ones by group, each with its words, its status and how
 *                   many kinds of evidence stand behind it (a count, never a score); loops and "taught before tested"
 *                   with their path; an experiment offered where a mark says one thing leads to another. With no kept
 *                   mark: "not assessed".
 *   About           the game, what was declared (or the two questions, if nothing was), the parts listed and whether
 *                   each was read, and the study's deletion, which names what goes.
 *
 * Every write answers the study's whole workbook, which replaces the page's. A refusal is worded from its code. No
 * text of the study is put in a URL, a log or the console.
 */
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { StatusBadge } from '@/components/ui/status-badge';
import { Textarea } from '@/components/ui/textarea';
import { Heading } from '@/components/ui/typography';
import { EntityDetailLayout } from '@/components/layout/EntityDetailLayout';
import { QuestionFrame } from '@/components/interview/QuestionFrame';
import { APP_ROUTES } from '@/lib/app-routes';
import { GAME_MOVE_GROUPS, GAME_MOVES, GAME_ROLE_KIND_DEFS, type GameMoveGroup } from '@/lib/game/dissection/vocabulary';
import { studiesApi, type AskView, type ClaimView, type NoteView, type StudyWorkbook } from '@/lib/game/evidence/api-client';
import { STUDY_COUNTRIES, type StudyCountry } from '@/lib/game/evidence/vocabulary';
import { useStudyRefusal } from './study-refusal';

type Tab = 'play' | 'notes' | 'found' | 'about';
type Api = ReturnType<typeof studiesApi>;
type Run = (work: () => Promise<StudyWorkbook>) => Promise<boolean>;

const KIND_LABELS = new Map<string, string>(GAME_ROLE_KIND_DEFS.map((k) => [k.code, k.label]));
const MOVE_BY_CODE = new Map<string, (typeof GAME_MOVES)[number]>(GAME_MOVES.map((m) => [m.code, m]));
/** Today as the author's own clock has it, YYYY-MM-DD: the day they played is theirs, not UTC's. */
const today = (): string => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const lines = (text: string): string[] =>
    text
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l !== '');

export function StudyPage({ workspaceSlug, initial }: { workspaceSlug: string; initial: StudyWorkbook }) {
    const t = useTranslations('game.study');
    const refusal = useStudyRefusal();
    const api = useMemo(() => studiesApi(workspaceSlug), [workspaceSlug]);
    const [w, setW] = useState(initial);
    const [tab, setTab] = useState<Tab>('play');
    const [error, setError] = useState<string | null>(null);
    const [downloading, setDownloading] = useState(false);
    const studyId = w.study.id;

    const run: Run = useCallback(
        async (work) => {
            setError(null);
            try {
                setW(await work());
                return true;
            } catch (err) {
                setError(t('page.failed', { reason: refusal(err) }));
                return false;
            }
        },
        [refusal, t],
    );

    const download = async () => {
        setDownloading(true);
        setError(null);
        try {
            await api.download(studyId);
        } catch (err) {
            setError(t('page.downloadFailed', { reason: refusal(err) }));
        } finally {
            setDownloading(false);
        }
    };

    return (
        <EntityDetailLayout
            back={{ href: APP_ROUTES.gameStudies(workspaceSlug), label: t('page.back') }}
            title={w.study.title}
            meta={
                <div className="flex flex-wrap items-center gap-tight text-sm text-content-muted">
                    <span>{t('page.version', { version: w.study.version })}</span>
                    {w.study.platform ? <span>{w.study.platform}</span> : null}
                    <StatusBadge variant="neutral">{t(`list.basisShort.${w.study.basis}`)}</StatusBadge>
                </div>
            }
            actions={
                <Button variant="secondary" size="sm" onClick={() => void download()} loading={downloading} data-testid="download-notes">
                    {downloading ? t('page.downloading') : t('page.download')}
                </Button>
            }
            tabs={[
                { key: 'play', label: t('tabs.play') },
                { key: 'notes', label: t('tabs.notes') },
                { key: 'found', label: t('tabs.found') },
                { key: 'about', label: t('tabs.about') },
            ]}
            activeTab={tab}
            onTabChange={(k) => setTab(k as Tab)}
            id="game-study"
        >
            <div className="space-y-section" data-testid={`study-tab-${tab}`}>
                <p className="text-sm text-content-muted" data-testid="not-backed-up">
                    {t('page.notBackedUp')}
                </p>
                {error ? (
                    <p className="text-sm text-content-error" role="alert" data-testid="study-error">
                        {error}
                    </p>
                ) : null}
                {Object.values(w.truncated).some(Boolean) ? <p className="text-sm text-content-muted">{t('page.truncated')}</p> : null}
                {tab === 'play' ? <PlayTab w={w} api={api} run={run} /> : null}
                {tab === 'notes' ? <NotesTab w={w} api={api} run={run} /> : null}
                {tab === 'found' ? <FoundTab w={w} api={api} run={run} /> : null}
                {tab === 'about' ? <AboutTab w={w} api={api} run={run} workspaceSlug={workspaceSlug} /> : null}
            </div>
        </EntityDetailLayout>
    );
}

/** Notes cannot be taken: said in words, from the same code a write would get. */
function NotesNotAllowed({ w }: { w: StudyWorkbook }) {
    const t = useTranslations('game.study');
    if (w.study.notes.allowed) return null;
    const reason = w.study.notes.reason;
    return (
        <p className="text-sm text-content-muted" data-testid="notes-not-allowed">
            {t.has(`refusals.${reason}`) ? t(`refusals.${reason}`) : t('page.notesNotAllowed')}
        </p>
    );
}

// ─── Play ───────────────────────────────────────────────────────────────────────────────────────────────────────────

function PlayTab({ w, api, run }: { w: StudyWorkbook; api: Api; run: Run }) {
    const t = useTranslations('game.study.play');
    const open = w.open;
    const asksOf = (sessionId: string) => w.asks.filter((a) => a.sessionId === sessionId);
    return (
        <div className="space-y-section">
            <NotesNotAllowed w={w} />
            {open ? (
                <section aria-labelledby="sitting-heading" className="space-y-default" data-testid="open-sitting">
                    <div className="flex flex-wrap items-center gap-tight">
                        <Heading level={2} id="sitting-heading">
                            {t('sitting', { number: open.session.position + 1 })}
                        </Heading>
                        <span className="text-sm text-content-muted">{t('asked', { count: open.session.asked, answered: open.session.answered })}</span>
                        <Button variant="secondary" size="sm" className="ml-auto" onClick={() => void run(() => api.stop(w.study.id, open.session.id))} data-testid="stop-sitting">
                            {t('stop')}
                        </Button>
                    </div>
                    {open.ask ? (
                        <PlayQuestionCard
                            key={open.ask.id}
                            ask={open.ask}
                            number={open.ask.position + 1}
                            total={open.session.lengthMode === 'QUESTIONS' ? open.session.questionsMax : null}
                            onAnswer={(body) => run(() => api.answer(w.study.id, open.ask!.id, body))}
                            onSkip={() => run(() => api.skip(w.study.id, open.ask!.id))}
                        />
                    ) : null}
                    <AnsweredInSitting w={w} asks={asksOf(open.session.id)} api={api} run={run} />
                </section>
            ) : w.study.notes.allowed ? (
                <StartSitting w={w} api={api} run={run} />
            ) : null}
            {w.sessions.length > 0 ? (
                <section aria-labelledby="sittings-heading" className="space-y-tight">
                    <Heading level={3} id="sittings-heading">
                        {t('sittings')}
                    </Heading>
                    <ul className="space-y-tight text-sm text-content-default" data-testid="sittings">
                        {[...w.sessions].reverse().map((s) => (
                            <li key={s.id} data-state={s.state}>
                                {t('sitting', { number: s.position + 1 })} · {s.captured} · {t('asked', { count: s.asked, answered: s.answered })}
                                {s.state === 'DONE' ? ` · ${t('done')}` : s.state === 'STOPPED' ? ` · ${t('stopped')}` : ''}
                            </li>
                        ))}
                    </ul>
                </section>
            ) : (
                <p className="text-sm text-content-muted">{t('none')}</p>
            )}
        </div>
    );
}

function StartSitting({ w, api, run }: { w: StudyWorkbook; api: Api; run: Run }) {
    const t = useTranslations('game.study.play');
    const [unitId, setUnitId] = useState<string>('');
    const [mode, setMode] = useState<'QUESTIONS' | 'UNTIL_STOPPED'>('QUESTIONS');
    const [count, setCount] = useState('10');
    const [captured, setCaptured] = useState(today());
    const [busy, setBusy] = useState(false);
    const start = async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true);
        await run(() => api.start(w.study.id, { unitId: unitId === '' ? null : unitId, lengthMode: mode, ...(mode === 'QUESTIONS' ? { questions: Number(count) } : {}), captured }));
        setBusy(false);
    };
    return (
        <Card className="space-y-default p-5">
            <form onSubmit={(e) => void start(e)} className="space-y-default" aria-labelledby="start-heading" data-testid="start-sitting">
                <Heading level={2} id="start-heading">
                    {t('startTitle')}
                </Heading>
                <p className="text-sm text-content-muted">{t('startHelp')}</p>
                {w.units.length > 0 ? (
                    <fieldset className="space-y-tight">
                        <legend id="start-part" className="text-sm font-medium text-content-emphasis">
                            {t('part')}
                        </legend>
                        <RadioGroup aria-labelledby="start-part" value={unitId} onValueChange={setUnitId}>
                            {[{ id: '', name: t('noPart') }, ...w.units].map((u) => (
                                <div key={u.id || 'none'} className="flex items-center gap-tight">
                                    <RadioGroupItem id={`start-part-${u.id || 'none'}`} value={u.id} />
                                    <label htmlFor={`start-part-${u.id || 'none'}`} className="text-sm text-content-default">
                                        {u.name}
                                    </label>
                                </div>
                            ))}
                        </RadioGroup>
                    </fieldset>
                ) : null}
                <fieldset className="space-y-tight">
                    <legend id="start-length" className="text-sm font-medium text-content-emphasis">
                        {t('length')}
                    </legend>
                    <RadioGroup aria-labelledby="start-length" value={mode} onValueChange={(v) => setMode(v as typeof mode)} data-testid="start-length">
                        {(['QUESTIONS', 'UNTIL_STOPPED'] as const).map((m) => (
                            <div key={m} className="flex items-center gap-tight">
                                <RadioGroupItem id={`start-length-${m}`} value={m} />
                                <label htmlFor={`start-length-${m}`} className="text-sm text-content-default">
                                    {m === 'QUESTIONS' ? t('lengthQuestions') : t('lengthUntil')}
                                </label>
                            </div>
                        ))}
                    </RadioGroup>
                </fieldset>
                {mode === 'QUESTIONS' ? (
                    <FormField label={t('questions')}>
                        <Input type="number" min={5} max={30} value={count} onChange={(e) => setCount(e.target.value)} data-testid="start-count" />
                    </FormField>
                ) : null}
                <FormField label={t('captured')}>
                    <Input type="date" value={captured} max={today()} onChange={(e) => setCaptured(e.target.value)} data-testid="start-captured" />
                </FormField>
                <Button type="submit" variant="primary" loading={busy} data-testid="start-submit">
                    {busy ? t('starting') : t('start')}
                </Button>
            </form>
        </Card>
    );
}

/** The question asked now: the lifted card, with a box for the answer and the two kinds of copied words kept apart. */
export function PlayQuestionCard({
    ask,
    number,
    total,
    onAnswer,
    onSkip,
}: {
    ask: AskView;
    number: number;
    total: number | null;
    onAnswer: (body: { text: string; marks?: { gameWords: string[]; othersWords: string[] }; picture?: { at: string; file: string } }) => Promise<boolean>;
    onSkip: () => Promise<boolean>;
}) {
    const t = useTranslations('game.study.play');
    const [text, setText] = useState('');
    const [gameWords, setGameWords] = useState('');
    const [othersWords, setOthersWords] = useState('');
    const [at, setAt] = useState('');
    const [file, setFile] = useState('');
    const [busy, setBusy] = useState<'save' | 'skip' | null>(null);
    const headingId = `play-question-${ask.id}`;
    const save = async () => {
        setBusy('save');
        const marks = { gameWords: lines(gameWords), othersWords: lines(othersWords) };
        await onAnswer({ text, ...(marks.gameWords.length + marks.othersWords.length > 0 ? { marks } : {}), ...(at.trim() || file.trim() ? { picture: { at, file } } : {}) });
        setBusy(null);
    };
    return (
        <QuestionFrame
            headingId={headingId}
            label={total ? t('questionOf', { number, total }) : t('question', { number })}
            testId="play-question"
            data={{ 'data-template': ask.templateKey }}
            badges={
                <>
                    {ask.group ? <StatusBadge variant="info">{t(`groups.${ask.group}`)}</StatusBadge> : null}
                    {ask.intent ? <StatusBadge variant="neutral">{t('intent')}</StatusBadge> : null}
                </>
            }
            text={ask.text}
        >
            <FormField label={t('yourAnswer')}>
                <Textarea
                    value={text}
                    rows={4}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && text.trim() !== '') {
                            e.preventDefault();
                            void save();
                        }
                    }}
                    data-testid="play-answer"
                />
            </FormField>
            <details className="space-y-tight rounded-md border border-border-subtle p-3">
                <summary className="cursor-pointer text-sm font-medium text-content-emphasis">{t('gameWords')}</summary>
                <FormField label={t('gameWords')} description={t('gameWordsHelp')}>
                    <Textarea value={gameWords} rows={2} onChange={(e) => setGameWords(e.target.value)} data-testid="play-game-words" />
                </FormField>
                <FormField label={t('othersWords')}>
                    <Textarea value={othersWords} rows={2} onChange={(e) => setOthersWords(e.target.value)} data-testid="play-others-words" />
                </FormField>
                <p className="text-sm font-medium text-content-emphasis">{t('picture')}</p>
                <FormField label={t('pictureAt')}>
                    <Input value={at} onChange={(e) => setAt(e.target.value)} data-testid="play-picture-at" />
                </FormField>
                <FormField label={t('pictureFile')}>
                    <Input value={file} onChange={(e) => setFile(e.target.value)} data-testid="play-picture-file" />
                </FormField>
                <p className="text-xs text-content-muted">{t('pictureStays')}</p>
            </details>
            <div className="flex flex-wrap items-center gap-tight">
                <Button variant="primary" size="sm" onClick={() => void save()} disabled={text.trim() === '' || busy !== null} loading={busy === 'save'} data-testid="play-save">
                    {busy === 'save' ? t('saving') : t('save')}
                </Button>
                <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                        setBusy('skip');
                        await onSkip();
                        setBusy(null);
                    }}
                    disabled={busy !== null}
                    loading={busy === 'skip'}
                    data-testid="play-skip"
                >
                    {t('skip')}
                </Button>
            </div>
        </QuestionFrame>
    );
}

function AnsweredInSitting({ w, asks, api, run }: { w: StudyWorkbook; asks: AskView[]; api: Api; run: Run }) {
    const notes = new Map(w.notes.map((n) => [n.id, n]));
    const settled = asks.filter((a) => a.state !== 'ASKED');
    if (settled.length === 0) return null;
    return (
        <ol className="space-y-default" data-testid="sitting-answers">
            {settled.map((a) => {
                const note = a.noteId ? notes.get(a.noteId) : undefined;
                return (
                    <li key={a.id}>
                        <SettledAsk ask={a} note={note ?? null} w={w} api={api} run={run} />
                    </li>
                );
            })}
        </ol>
    );
}

function SettledAsk({ ask, note, w, api, run }: { ask: AskView; note: NoteView | null; w: StudyWorkbook; api: Api; run: Run }) {
    const t = useTranslations('game.study.play');
    return (
        <Card className="space-y-tight p-4" data-testid="settled-ask" data-state={ask.state}>
            <div className="flex flex-wrap items-center gap-tight text-xs text-content-muted">
                <span className="font-semibold text-content-emphasis">{t('question', { number: ask.position + 1 })}</span>
                <StatusBadge variant={ask.state === 'ANSWERED' ? 'success' : 'neutral'}>{ask.state === 'ANSWERED' ? t('answered') : t('skipped')}</StatusBadge>
            </div>
            <p className="text-sm font-medium text-content-emphasis">{ask.text}</p>
            {note ? <NoteCard note={note} w={w} api={api} run={run} ask={ask} compact /> : null}
        </Card>
    );
}

// ─── Notes ──────────────────────────────────────────────────────────────────────────────────────────────────────────

function NotesTab({ w, api, run }: { w: StudyWorkbook; api: Api; run: Run }) {
    const t = useTranslations('game.study.notes');
    const askOf = new Map(w.asks.map((a) => [a.id, a]));
    return (
        <div className="space-y-section">
            <section aria-labelledby="notes-heading" className="space-y-default">
                <Heading level={2} id="notes-heading">
                    {t('title')}
                </Heading>
                {w.notes.length === 0 ? (
                    <p className="text-sm text-content-muted" data-testid="notes-empty">
                        {t('empty')}
                    </p>
                ) : (
                    <ul className="space-y-default" data-testid="notes-list">
                        {[...w.notes].reverse().map((n) => (
                            <li key={n.id}>
                                <NoteCard note={n} w={w} api={api} run={run} ask={n.askId ? (askOf.get(n.askId) ?? null) : null} />
                            </li>
                        ))}
                    </ul>
                )}
            </section>
            {w.study.notes.allowed ? <WebNoteForm w={w} api={api} run={run} /> : null}
        </div>
    );
}

const spanText = (n: NoteView, s: { start: number; end: number }): string => n.text.slice(s.start, s.end);

function NoteCard({ note, w, api, run, ask, compact = false }: { note: NoteView; w: StudyWorkbook; api: Api; run: Run; ask: AskView | null; compact?: boolean }) {
    const t = useTranslations('game.study.notes');
    const [open, setOpen] = useState<'mark' | 'correct' | null>(null);
    const session = note.sessionId ? w.sessions.find((s) => s.id === note.sessionId) : undefined;
    const marks = w.claims.filter((c) => c.quote?.itemId === note.id);
    const changeable = note.kind === 'PLAY_NOTE' && note.correctedBy === null && w.study.notes.allowed;
    const body: ReactNode = (
        <>
            {!compact && note.question ? <p className="text-sm font-medium text-content-emphasis">{note.question}</p> : null}
            <div className="flex flex-wrap gap-tight text-xs text-content-muted">
                {note.kind === 'PLAY_NOTE' && session ? <span>{t('from', { number: session.position + 1, date: note.date })}</span> : null}
                {note.kind === 'WEB_PAGE' ? <span>{t('web', { date: note.date })}</span> : null}
                {note.corrects ? <StatusBadge variant="neutral">{t('correction')}</StatusBadge> : null}
                {note.correctedBy ? <StatusBadge variant="neutral">{t('corrected')}</StatusBadge> : null}
                {marks.length > 0 ? <StatusBadge variant="info">{t('marked', { count: marks.length })}</StatusBadge> : null}
            </div>
            {note.web ? (
                <p className="text-sm text-content-default">
                    <span className="break-all">{note.web.address}</span> · <span data-testid="not-checked">{t('notChecked')}</span>
                </p>
            ) : null}
            {note.experiment ? <p className="text-sm font-medium text-content-emphasis">{t('experiment', { question: note.experiment.question })}</p> : null}
            {note.text ? (
                <p className="whitespace-pre-wrap text-sm text-content-default" data-testid="note-text">
                    {note.text}
                </p>
            ) : null}
            {note.marks.gameWords.length > 0 ? (
                <p className="text-sm text-content-muted" data-testid="note-game-words">
                    {t('gameWords')}: {note.marks.gameWords.map((s) => `“${spanText(note, s)}”`).join(', ')}
                </p>
            ) : null}
            {note.marks.othersWords.length > 0 || note.web?.quote ? (
                <p className="text-sm text-content-muted" data-testid="note-others-words">
                    {t('othersWords')}: {[...note.marks.othersWords.map((s) => spanText(note, s)), ...(note.web?.quote ? [note.web.quote] : [])].map((q) => `“${q}”`).join(', ')}
                </p>
            ) : null}
            {note.picture ? <p className="text-sm text-content-muted">{t('picture', { where: [note.picture.at, note.picture.file].filter((x) => x !== '').join(', ') })}</p> : null}
            {changeable ? (
                <div className="flex flex-wrap gap-tight">
                    <Button variant="secondary" size="sm" onClick={() => setOpen(open === 'mark' ? null : 'mark')} aria-expanded={open === 'mark'} data-testid="note-mark">
                        {t('mark')}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setOpen(open === 'correct' ? null : 'correct')} aria-expanded={open === 'correct'} data-testid="note-correct">
                        {t('correct')}
                    </Button>
                </div>
            ) : null}
            {open === 'mark' ? <MarkForm note={note} ask={ask} w={w} onDone={() => setOpen(null)} onMark={(body) => run(() => api.mark(w.study.id, body))} /> : null}
            {open === 'correct' ? <CorrectForm note={note} onDone={() => setOpen(null)} onCorrect={(body) => run(() => api.correct(w.study.id, note.id, body))} /> : null}
        </>
    );
    return compact ? (
        <div className="space-y-tight" data-testid="note" data-kind={note.kind}>
            {body}
        </div>
    ) : (
        <Card className="space-y-tight p-4" data-testid="note" data-kind={note.kind}>
            {body}
        </Card>
    );
}

function CorrectForm({ note, onCorrect, onDone }: { note: NoteView; onCorrect: (b: { text: string; marks?: { gameWords: string[]; othersWords: string[] } }) => Promise<boolean>; onDone: () => void }) {
    const t = useTranslations('game.study.notes');
    const tPlay = useTranslations('game.study.play');
    const [text, setText] = useState(note.text);
    const [gameWords, setGameWords] = useState(note.marks.gameWords.map((s) => spanText(note, s)).join('\n'));
    const [othersWords, setOthersWords] = useState(note.marks.othersWords.map((s) => spanText(note, s)).join('\n'));
    const [busy, setBusy] = useState(false);
    return (
        <form
            className="space-y-tight rounded-md border border-border-subtle p-3"
            onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                const ok = await onCorrect({ text, marks: { gameWords: lines(gameWords), othersWords: lines(othersWords) } });
                setBusy(false);
                if (ok) onDone();
            }}
            data-testid="correct-form"
        >
            <FormField label={tPlay('yourAnswer')}>
                <Textarea value={text} rows={4} onChange={(e) => setText(e.target.value)} data-testid="correct-text" />
            </FormField>
            <FormField label={tPlay('gameWords')} description={tPlay('gameWordsHelp')}>
                <Textarea value={gameWords} rows={2} onChange={(e) => setGameWords(e.target.value)} data-testid="correct-game-words" />
            </FormField>
            <FormField label={tPlay('othersWords')}>
                <Textarea value={othersWords} rows={2} onChange={(e) => setOthersWords(e.target.value)} />
            </FormField>
            <div className="flex gap-tight">
                <Button type="submit" variant="primary" size="sm" loading={busy} disabled={text.trim() === ''} data-testid="correct-save">
                    {t('correctSave')}
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={onDone}>
                    {t('cancel')}
                </Button>
            </div>
        </form>
    );
}

/** The roles the study's marks already name, kind by kind: offered again, so one thing keeps one name. */
function knownRoles(claims: readonly ClaimView[]): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const c of claims) {
        if (c.decision === 'REJECTED') continue;
        for (const f of Object.values(c.slots)) {
            const list = out.get(f.kind) ?? [];
            if (!list.includes(f.name)) list.push(f.name);
            out.set(f.kind, list);
        }
    }
    return out;
}

function MarkForm({ note, ask, w, onMark, onDone }: { note: NoteView; ask: AskView | null; w: StudyWorkbook; onMark: (b: Parameters<Api['mark']>[1]) => Promise<boolean>; onDone: () => void }) {
    const t = useTranslations('game.study.notes');
    const tFound = useTranslations('game.study.found');
    const suggested = (ask?.leadsTo.moves ?? []).filter((m) => MOVE_BY_CODE.has(m));
    const [quote, setQuote] = useState(note.text.length <= 600 ? note.text : note.text.slice(0, 600));
    const [move, setMove] = useState<string>(suggested[0] ?? GAME_MOVES[0]!.code);
    const [names, setNames] = useState<Record<string, string>>({});
    const [kinds, setKinds] = useState<Record<string, string>>({});
    const [value, setValue] = useState('');
    const [unit, setUnit] = useState('');
    const [samples, setSamples] = useState('');
    const [ownReading, setOwnReading] = useState(false);
    const [busy, setBusy] = useState(false);
    const def = MOVE_BY_CODE.get(move)!;
    const roles = knownRoles(w.claims);
    const preferred = ask?.leadsTo.roleKinds ?? [];
    // A kind picked for a slot of another move counts only where this move's slot takes it too.
    const kindOf = (slot: (typeof def.slots)[number]): string => {
        const picked = kinds[slot.key];
        return picked !== undefined && (slot.accepts as readonly string[]).includes(picked) ? picked : (slot.accepts.find((k) => preferred.includes(k)) ?? slot.accepts[0]!);
    };
    const groups: Array<{ label: string; moves: string[] }> = [
        ...(suggested.length > 0 ? [{ label: t('suggested'), moves: suggested }] : []),
        ...GAME_MOVE_GROUPS.map((g: GameMoveGroup) => ({ label: tFound(`groups.${g}`), moves: GAME_MOVES.filter((m) => m.group === g && !suggested.includes(m.code)).map((m) => m.code) })),
    ];
    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true);
        const slots = Object.fromEntries(def.slots.flatMap((s) => ((names[s.key] ?? '').trim() === '' ? [] : [[s.key, { name: names[s.key]!, kind: kindOf(s) }]])));
        const ok = await onMark({
            itemId: note.id,
            quote,
            move,
            slots,
            ...(value.trim() !== '' && Number.isFinite(Number(value)) ? { number: { value: Number(value), ...(unit.trim() ? { unit } : {}), ...(samples.trim() ? { samples: Number(samples) } : {}) } } : {}),
            ownReading,
        });
        setBusy(false);
        if (ok) onDone();
    };
    const formId = `mark-${note.id}`;
    return (
        <form className="space-y-default rounded-md border border-border-subtle p-3" onSubmit={(e) => void submit(e)} aria-labelledby={`${formId}-title`} data-testid="mark-form">
            <p id={`${formId}-title`} className="text-sm font-medium text-content-emphasis">
                {t('markTitle')}
            </p>
            <FormField label={t('markQuote')}>
                <Textarea value={quote} rows={2} onChange={(e) => setQuote(e.target.value)} data-testid="mark-quote" />
            </FormField>
            <fieldset className="space-y-tight">
                <legend id={`${formId}-move`} className="text-sm font-medium text-content-emphasis">
                    {t('markMove')}
                </legend>
                <RadioGroup aria-labelledby={`${formId}-move`} value={move} onValueChange={setMove} className="max-h-72 space-y-default overflow-y-auto" data-testid="mark-move">
                    {groups.map((g) => (
                        <div key={g.label} className="space-y-tight" role="group" aria-label={g.label}>
                            <p className="text-xs font-semibold text-content-muted">{g.label}</p>
                            {g.moves.map((code) => {
                                const m = MOVE_BY_CODE.get(code)!;
                                return (
                                    <div key={code} className="flex items-start gap-tight">
                                        <RadioGroupItem id={`${formId}-move-${code}`} value={code} />
                                        <label htmlFor={`${formId}-move-${code}`} className="text-sm text-content-default">
                                            <span className="font-medium">{m.label}</span> <span className="text-content-muted">— {m.definition}</span>
                                        </label>
                                    </div>
                                );
                            })}
                        </div>
                    ))}
                </RadioGroup>
            </fieldset>
            {def.slots.map((slot) => (
                <fieldset key={`${move}-${slot.key}`} className="space-y-tight rounded-md border border-border-subtle p-2" data-testid="mark-slot" data-slot={slot.key}>
                    <legend className="px-1 text-sm font-medium text-content-emphasis">{slot.required ? t('slotRequired', { slot: slot.key }) : t('slot', { slot: slot.key })}</legend>
                    <FormField label={t('slotName')}>
                        <Input value={names[slot.key] ?? ''} onChange={(e) => setNames({ ...names, [slot.key]: e.target.value })} list={`${formId}-${slot.key}-roles`} data-testid="mark-slot-name" />
                    </FormField>
                    <datalist id={`${formId}-${slot.key}-roles`}>
                        {(roles.get(kindOf(slot)) ?? []).map((n) => (
                            <option key={n} value={n} />
                        ))}
                    </datalist>
                    {slot.accepts.length > 1 ? (
                        <RadioGroup aria-label={t('slotKind')} value={kindOf(slot)} onValueChange={(v) => setKinds({ ...kinds, [slot.key]: v })} className="flex flex-wrap gap-default">
                            {slot.accepts.map((k) => (
                                <div key={k} className="flex items-center gap-1">
                                    <RadioGroupItem id={`${formId}-${slot.key}-${k}`} value={k} />
                                    <label htmlFor={`${formId}-${slot.key}-${k}`} className="text-sm text-content-default">
                                        {KIND_LABELS.get(k) ?? k}
                                    </label>
                                </div>
                            ))}
                        </RadioGroup>
                    ) : (
                        <p className="text-xs text-content-muted">{KIND_LABELS.get(slot.accepts[0]!) ?? slot.accepts[0]}</p>
                    )}
                </fieldset>
            ))}
            <details className="space-y-tight">
                <summary className="cursor-pointer text-sm font-medium text-content-emphasis">{t('number')}</summary>
                <FormField label={t('numberValue')}>
                    <Input type="number" value={value} onChange={(e) => setValue(e.target.value)} data-testid="mark-number" />
                </FormField>
                <FormField label={t('numberUnit')}>
                    <Input value={unit} onChange={(e) => setUnit(e.target.value)} data-testid="mark-unit" />
                </FormField>
                <FormField label={t('numberSamples')}>
                    <Input type="number" min={1} value={samples} onChange={(e) => setSamples(e.target.value)} data-testid="mark-samples" />
                </FormField>
            </details>
            {ask?.intent ? (
                <div className="flex items-center gap-tight">
                    <Checkbox id={`${formId}-own`} checked={ownReading} onCheckedChange={(v) => setOwnReading(v === true)} />
                    <label htmlFor={`${formId}-own`} className="text-sm text-content-default">
                        {t('ownReading')}
                    </label>
                </div>
            ) : null}
            <div className="flex gap-tight">
                <Button type="submit" variant="primary" size="sm" loading={busy} data-testid="mark-save">
                    {t('markSave')}
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={onDone}>
                    {t('cancel')}
                </Button>
            </div>
        </form>
    );
}

function WebNoteForm({ w, api, run }: { w: StudyWorkbook; api: Api; run: Run }) {
    const t = useTranslations('game.study.notes');
    const [address, setAddress] = useState('');
    const [readOn, setReadOn] = useState(today());
    const [words, setWords] = useState('');
    const [quote, setQuote] = useState('');
    const [busy, setBusy] = useState(false);
    return (
        <Card className="space-y-default p-5">
            <form
                className="space-y-default"
                aria-labelledby="web-note-heading"
                onSubmit={async (e) => {
                    e.preventDefault();
                    setBusy(true);
                    const ok = await run(() => api.webNote(w.study.id, { address, readOn, words, ...(quote.trim() ? { quote } : {}) }));
                    setBusy(false);
                    if (ok) {
                        setAddress('');
                        setWords('');
                        setQuote('');
                    }
                }}
                data-testid="web-note-form"
            >
                <Heading level={2} id="web-note-heading">
                    {t('webTitle')}
                </Heading>
                <p className="text-sm text-content-muted">{t('webHelp')}</p>
                <FormField label={t('address')}>
                    <Input type="url" value={address} onChange={(e) => setAddress(e.target.value)} data-testid="web-address" />
                </FormField>
                <FormField label={t('readOn')}>
                    <Input type="date" value={readOn} max={today()} onChange={(e) => setReadOn(e.target.value)} />
                </FormField>
                <FormField label={t('words')}>
                    <Textarea value={words} rows={3} onChange={(e) => setWords(e.target.value)} data-testid="web-words" />
                </FormField>
                <FormField label={t('quote')}>
                    <Textarea value={quote} rows={2} onChange={(e) => setQuote(e.target.value)} data-testid="web-quote" />
                </FormField>
                <Button type="submit" variant="primary" size="sm" loading={busy} disabled={address.trim() === '' || words.trim() === ''} data-testid="web-save">
                    {t('webSave')}
                </Button>
            </form>
        </Card>
    );
}

// ─── What I found ───────────────────────────────────────────────────────────────────────────────────────────────────

function FoundTab({ w, api, run }: { w: StudyWorkbook; api: Api; run: Run }) {
    const t = useTranslations('game.study.found');
    const byId = new Map(w.claims.map((c) => [c.id, c]));
    const pending = w.claims.filter((c) => c.decision === 'PENDING');
    const f = w.found;
    return (
        <div className="space-y-section">
            {pending.length > 0 ? (
                <section aria-labelledby="pending-heading" className="space-y-default">
                    <Heading level={2} id="pending-heading">
                        {t('pending')}
                    </Heading>
                    <p className="text-sm text-content-muted">{t('pendingHelp')}</p>
                    <ul className="space-y-tight" data-testid="pending-claims">
                        {pending.map((c) => (
                            <li key={c.id}>
                                <ClaimCard claim={c}>
                                    <Button variant="secondary" size="sm" onClick={() => void run(() => api.decide(w.study.id, c.id, 'KEPT'))} data-testid="claim-keep">
                                        {t('keep')}
                                    </Button>
                                    <Button variant="secondary" size="sm" onClick={() => void run(() => api.decide(w.study.id, c.id, 'REJECTED'))} data-testid="claim-reject">
                                        {t('reject')}
                                    </Button>
                                </ClaimCard>
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}
            <section aria-labelledby="found-heading" className="space-y-default" data-testid="found">
                <Heading level={2} id="found-heading">
                    {t('title')}
                </Heading>
                {f.state === 'NOT_ASSESSED' ? (
                    <p className="text-sm text-content-muted" data-testid="found-not-assessed">
                        {f.reason === 'NO_KEPT_CLAIM' ? t('notAssessed') : t('shape')}
                    </p>
                ) : (
                    <>
                        {f.groups.map((g) => (
                            <div key={g.group} className="space-y-tight" data-testid="found-group" data-group={g.group}>
                                <Heading level={3}>{t(`groups.${g.group}`)}</Heading>
                                <ul className="space-y-tight">
                                    {g.claimIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])).map((c) => (
                                        <li key={c.id}>
                                            <ClaimCard claim={c}>{c.offersExperiment && !c.hasExperiment && w.study.notes.allowed ? <ExperimentForm claim={c} onSave={(body) => run(() => api.experiment(w.study.id, c.id, body))} /> : null}</ClaimCard>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                        <div className="space-y-tight" data-testid="found-loops">
                            <Heading level={3}>{t('loops')}</Heading>
                            {f.loops.length > 0 ? (
                                <ul className="list-inside list-disc text-sm text-content-default">
                                    {f.loops.map((l) => (
                                        <li key={l.path.join('→')} data-testid="found-loop">
                                            {t('loop', { path: l.path.join(' → ') })}
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="text-sm text-content-muted">{f.noLoopFound ? t('noLoop') : t('loopsUnknown')}</p>
                            )}
                        </div>
                        {f.lessons.length > 0 ? (
                            <div className="space-y-tight" data-testid="found-lessons">
                                <Heading level={3}>{t('lessons')}</Heading>
                                <ul className="list-inside list-disc text-sm text-content-default">
                                    {f.lessons.map((l) => (
                                        <li key={l.skill} data-value={l.value}>
                                            {l.value === 'TRUE'
                                                ? t('lessonTrue', { skill: l.skill })
                                                : l.value === 'NOT_FOUND'
                                                  ? t('lessonNotFound', { skill: l.skill })
                                                  : t('lessonUnknown', { skill: l.skill, parts: l.partsNotRead.map((p) => (p === 'unplaced' ? t('unplaced') : p)).join(', ') })}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ) : null}
                        {f.leftOut > 0 ? <p className="text-sm text-content-muted">{t('leftOut', { count: f.leftOut })}</p> : null}
                    </>
                )}
            </section>
        </div>
    );
}

function ClaimCard({ claim: c, children }: { claim: ClaimView; children?: ReactNode }) {
    const t = useTranslations('game.study.found');
    const move = c.move ? MOVE_BY_CODE.get(c.move) : undefined;
    return (
        <Card className="space-y-tight p-4" data-testid="claim" data-decision={c.decision} data-status={c.status}>
            <div className="flex flex-wrap items-center gap-tight text-xs text-content-muted">
                {move ? <span className="font-semibold text-content-emphasis">{move.label}</span> : null}
                <StatusBadge variant="neutral">{t(`status.${c.status}`)}</StatusBadge>
                {c.ownReading ? <StatusBadge variant="neutral">{t('ownReading')}</StatusBadge> : null}
                <span data-testid="claim-kinds">{t('kinds', { count: c.kindsBehind })}</span>
                {c.hasExperiment ? <StatusBadge variant="info">{t('hasExperiment')}</StatusBadge> : null}
                {c.decision !== 'PENDING' ? <StatusBadge variant={c.decision === 'KEPT' ? 'success' : 'neutral'}>{c.decision === 'KEPT' ? t('kept') : t('rejected')}</StatusBadge> : null}
            </div>
            <p className="whitespace-pre-wrap text-sm text-content-default">“{c.text}”</p>
            {Object.keys(c.slots).length > 0 ? (
                <p className="text-xs text-content-muted">
                    {Object.entries(c.slots)
                        .map(([slot, f]) => `${slot}: ${f.name} (${KIND_LABELS.get(f.kind) ?? f.kind})`)
                        .join(' · ')}
                </p>
            ) : null}
            {c.number ? (
                <p className="text-xs text-content-muted">
                    {c.number.value} {c.number.unit} · ×{c.number.samples} · {c.number.gameVersion} · {c.number.platform}
                </p>
            ) : null}
            {children ? <div className="flex flex-wrap gap-tight">{children}</div> : null}
        </Card>
    );
}

function ExperimentForm({ claim, onSave }: { claim: ClaimView; onSave: (b: { question: string; steps: string[]; tries: string[]; on: string }) => Promise<boolean> }) {
    const t = useTranslations('game.study.found');
    const [open, setOpen] = useState(false);
    const [question, setQuestion] = useState('');
    const [steps, setSteps] = useState('');
    const [tries, setTries] = useState(['', '', '']);
    const [busy, setBusy] = useState(false);
    if (!open)
        return (
            <Button variant="secondary" size="sm" onClick={() => setOpen(true)} data-testid="claim-experiment">
                {t('experiment')}
            </Button>
        );
    return (
        <form
            className="w-full space-y-tight rounded-md border border-border-subtle p-3"
            aria-labelledby={`experiment-${claim.id}`}
            onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                const ok = await onSave({ question, steps: lines(steps), tries, on: today() });
                setBusy(false);
                if (ok) setOpen(false);
            }}
            data-testid="experiment-form"
        >
            <p id={`experiment-${claim.id}`} className="text-sm font-medium text-content-emphasis">
                {t('experimentTitle')}
            </p>
            <p className="text-sm text-content-muted">{t('experimentHelp')}</p>
            <FormField label={t('experimentQuestion')}>
                <Input value={question} onChange={(e) => setQuestion(e.target.value)} />
            </FormField>
            <FormField label={t('experimentSteps')}>
                <Textarea value={steps} rows={2} onChange={(e) => setSteps(e.target.value)} />
            </FormField>
            {tries.map((v, i) => (
                <FormField key={i} label={t('experimentTry', { number: i + 1 })}>
                    <Textarea value={v} rows={2} onChange={(e) => setTries(tries.map((x, j) => (j === i ? e.target.value : x)))} />
                </FormField>
            ))}
            <Button type="submit" variant="primary" size="sm" loading={busy} disabled={question.trim() === '' || lines(steps).length === 0 || tries.some((x) => x.trim() === '')}>
                {t('experimentSave')}
            </Button>
        </form>
    );
}

// ─── About ──────────────────────────────────────────────────────────────────────────────────────────────────────────

function AboutTab({ w, api, run, workspaceSlug }: { w: StudyWorkbook; api: Api; run: Run; workspaceSlug: string }) {
    const t = useTranslations('game.study.about');
    const tCreate = useTranslations('game.study.create');
    const tStudy = useTranslations('game.study');
    const refusal = useStudyRefusal();
    const router = useRouter();
    const [part, setPart] = useState('');
    const [confirm, setConfirm] = useState(false);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const d = w.study.declaration;
    return (
        <div className="space-y-section">
            <section aria-labelledby="about-game" className="space-y-tight">
                <Heading level={2} id="about-game">
                    {t('game')}
                </Heading>
                <dl className="grid grid-cols-[max-content_1fr] gap-x-default gap-y-1 text-sm">
                    <dt className="text-content-muted">{tCreate('gameTitle')}</dt>
                    <dd className="text-content-default">{w.study.title}</dd>
                    <dt className="text-content-muted">{tCreate('version')}</dt>
                    <dd className="text-content-default">{w.study.version}</dd>
                    {w.study.platform ? (
                        <>
                            <dt className="text-content-muted">{tCreate('platform')}</dt>
                            <dd className="text-content-default">{w.study.platform}</dd>
                        </>
                    ) : null}
                    {w.study.store ? (
                        <>
                            <dt className="text-content-muted">{tCreate('store')}</dt>
                            <dd className="text-content-default">{w.study.store}</dd>
                        </>
                    ) : null}
                    <dt className="text-content-muted">{t('basis')}</dt>
                    <dd className="text-content-default">{tCreate(`basisOptions.${w.study.basis}`)}</dd>
                </dl>
            </section>
            <section aria-labelledby="about-declaration" className="space-y-tight" data-testid="about-declaration">
                <Heading level={2} id="about-declaration">
                    {t('declaration')}
                </Heading>
                {d ? (
                    <>
                        <p className="text-sm text-content-default">{tCreate('declaration')}</p>
                        <p className="text-sm text-content-muted">{t('declaredOn', { date: d.createdAt.slice(0, 10) })}</p>
                        {d.country === 'US' || d.country === 'OTHER' ? (
                            <p className="text-sm text-content-muted" data-testid="outside-eu">
                                {tStudy('outsideEu')}
                            </p>
                        ) : null}
                    </>
                ) : (
                    <DeclareForm w={w} api={api} onDeclared={() => void run(() => api.workbook(w.study.id))} />
                )}
                <p className="text-sm text-content-muted">{tCreate('recorded')}</p>
            </section>
            <section aria-labelledby="about-parts" className="space-y-tight" data-testid="about-parts">
                <Heading level={2} id="about-parts">
                    {t('parts')}
                </Heading>
                <p className="text-sm text-content-muted">{t('partsHelp')}</p>
                {w.units.length === 0 ? <p className="text-sm text-content-muted">{t('noParts')}</p> : null}
                <ul className="space-y-tight">
                    {w.units.map((u) => (
                        <li key={u.id} className="flex flex-wrap items-center gap-tight text-sm" data-testid="part" data-state={u.state}>
                            <span className="text-content-default">{u.name}</span>
                            <StatusBadge variant={u.state === 'READ' ? 'success' : 'neutral'}>{u.state === 'READ' ? t('read') : t('cut')}</StatusBadge>
                            {w.study.notes.allowed ? (
                                <Button variant="secondary" size="sm" onClick={() => void run(() => api.setUnit(w.study.id, u.id, u.state === 'READ' ? 'CUT' : 'READ'))} data-testid="part-toggle">
                                    {u.state === 'READ' ? t('markCut') : t('markRead')}
                                </Button>
                            ) : null}
                        </li>
                    ))}
                </ul>
                {w.study.notes.allowed ? (
                    <form
                        className="flex flex-wrap items-end gap-tight"
                        onSubmit={async (e) => {
                            e.preventDefault();
                            if (await run(() => api.addUnit(w.study.id, part))) setPart('');
                        }}
                    >
                        <FormField label={t('partName')}>
                            <Input value={part} onChange={(e) => setPart(e.target.value)} data-testid="part-name" />
                        </FormField>
                        <Button type="submit" variant="secondary" size="sm" disabled={part.trim() === ''} data-testid="part-add">
                            {t('partAdd')}
                        </Button>
                    </form>
                ) : null}
            </section>
            <section aria-labelledby="about-delete" className="space-y-tight">
                <Heading level={2} id="about-delete">
                    {t('delete')}
                </Heading>
                <p className="text-sm text-content-muted">{t('deleteHelp')}</p>
                {deleteError ? (
                    <p className="text-sm text-content-error" role="alert">
                        {deleteError}
                    </p>
                ) : null}
                <Button variant="destructive" size="sm" onClick={() => setConfirm(true)} data-testid="study-delete">
                    {t('delete')}
                </Button>
                <Modal.Confirm
                    showModal={confirm}
                    setShowModal={setConfirm}
                    title={t('delete')}
                    description={t('deleteHelp')}
                    tone="danger"
                    confirmLabel={t('deleteConfirm')}
                    cancelLabel={t('deleteCancel')}
                    onConfirm={async () => {
                        try {
                            await api.remove(w.study.id);
                            router.push(APP_ROUTES.gameStudies(workspaceSlug));
                        } catch (err) {
                            setDeleteError(refusal(err));
                        }
                    }}
                />
            </section>
            <p className="text-xs text-content-muted">
                <Link href={APP_ROUTES.gameStudies(workspaceSlug)} className="text-content-brand hover:underline">
                    {tStudy('page.back')}
                </Link>
            </p>
        </div>
    );
}

function DeclareForm({ w, api, onDeclared }: { w: StudyWorkbook; api: Api; onDeclared: () => void }) {
    const t = useTranslations('game.study.about');
    const tCreate = useTranslations('game.study.create');
    const tStudy = useTranslations('game.study');
    const refusal = useStudyRefusal();
    const [lawfulCopy, setLawfulCopy] = useState(false);
    const [noDuty, setNoDuty] = useState(false);
    const [country, setCountry] = useState<StudyCountry>('BULGARIA');
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    return (
        <form
            className="space-y-tight rounded-md border border-border-subtle p-3"
            onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setError(null);
                try {
                    await api.declare(w.study.id, { lawfulCopy, noDuty, country });
                    onDeclared();
                } catch (err) {
                    setError(refusal(err));
                } finally {
                    setBusy(false);
                }
            }}
            data-testid="declare-form"
        >
            <p className="text-sm text-content-muted">{t('notDeclared')}</p>
            <div className="flex items-start gap-tight">
                <Checkbox id="declare-lawful" checked={lawfulCopy} onCheckedChange={(v) => setLawfulCopy(v === true)} data-testid="declare-lawful" />
                <label htmlFor="declare-lawful" className="text-sm text-content-default">
                    {tCreate('lawful')}
                </label>
            </div>
            <div className="flex items-start gap-tight">
                <Checkbox id="declare-no-duty" checked={noDuty} onCheckedChange={(v) => setNoDuty(v === true)} data-testid="declare-no-duty" />
                <label htmlFor="declare-no-duty" className="text-sm text-content-default">
                    {tCreate('noDuty')}
                </label>
            </div>
            <fieldset className="space-y-tight">
                <legend id="declare-country" className="text-sm font-medium text-content-emphasis">
                    {tCreate('country')}
                </legend>
                <RadioGroup aria-labelledby="declare-country" value={country} onValueChange={(v) => setCountry(v as StudyCountry)}>
                    {STUDY_COUNTRIES.map((c) => (
                        <div key={c} className="flex items-center gap-tight">
                            <RadioGroupItem id={`declare-country-${c}`} value={c} />
                            <label htmlFor={`declare-country-${c}`} className="text-sm text-content-default">
                                {tCreate(`countries.${c}`)}
                            </label>
                        </div>
                    ))}
                </RadioGroup>
                {country === 'US' || country === 'OTHER' ? <p className="text-sm text-content-muted">{tStudy('outsideEu')}</p> : null}
            </fieldset>
            {error ? (
                <p className="text-sm text-content-error" role="alert" data-testid="declare-error">
                    {error}
                </p>
            ) : null}
            <Button type="submit" variant="primary" size="sm" loading={busy} data-testid="declare-submit">
                {t('declareSave')}
            </Button>
        </form>
    );
}
