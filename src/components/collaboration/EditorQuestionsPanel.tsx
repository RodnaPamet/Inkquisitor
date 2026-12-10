'use client';

/**
 * Editor questions (Phase 7.3, D46): on an interview's page, a collaborator who may ask (`interview.ask`) writes a
 * question about one of the interview's elements and fields; it waits in the session's queue and is asked FIRST, exactly
 * as written, in the author's next round (no model rewords it). The author sees the queue; the writer may withdraw a
 * waiting one. A refusal is worded from its `details.reason`.
 */
import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { FormField } from '@/components/ui/form-field';
import { Textarea } from '@/components/ui/textarea';
import { StatusBadge } from '@/components/ui/status-badge';
import { bibleFetch, reasonOf } from '@/lib/bible/api-client';
import { COLLAB_API, type EditorQuestionView } from '@/lib/collaboration/api-client';
import { EDITOR_QUESTION_TEXT_MAX } from '@/lib/collaboration/vocabulary';

const KNOWN_REASONS = ['EDITOR_QUEUE_FULL', 'EDITOR_QUESTION_DUPLICATE', 'QUESTION_EMPTY', 'QUESTION_TOO_LONG', 'INTERVIEW_ENDED', 'ELEMENT_NOT_IN_SCOPE', 'FIELD_UNKNOWN'];

export interface EditorQuestionsPanelProps {
    workspaceSlug: string;
    bookId: string;
    sessionId: string;
    /** The interview's elements a question may be about, each with its fields' labels by key. */
    elements: Array<{ id: string; name: string; fields: Array<{ key: string; label: string }> }>;
    canAsk: boolean;
    initial: EditorQuestionView[];
    /** Questions left queued in a session that ended before asking them (the 7.3 review): said, never hidden. */
    waitingAfterEnd?: number;
    /** 'MINE' when the viewer is a collaborator, who sees only its own questions. */
    scope?: 'ALL' | 'MINE';
}

export function EditorQuestionsPanel({ workspaceSlug, bookId, sessionId, elements, canAsk, initial, waitingAfterEnd = 0, scope = 'ALL' }: EditorQuestionsPanelProps) {
    const t = useTranslations('collaboration.editorQuestions');
    const [questions, setQuestions] = useState(initial);
    const [elementId, setElementId] = useState<string | null>(elements[0]?.id ?? null);
    const [fieldKey, setFieldKey] = useState<string | null>(elements[0]?.fields[0]?.key ?? null);
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const url = COLLAB_API.editorQuestions(workspaceSlug, bookId, sessionId);

    const element = elements.find((e) => e.id === elementId) ?? null;
    const elementOptions: ComboboxOption[] = elements.map((e) => ({ value: e.id, label: e.name }));
    const fieldOptions: ComboboxOption[] = (element?.fields ?? []).map((f) => ({ value: f.key, label: f.label }));
    const nameOf = (id: string) => elements.find((e) => e.id === id)?.name ?? '—';
    const fieldOf = (eid: string, key: string) => elements.find((e) => e.id === eid)?.fields.find((f) => f.key === key)?.label ?? key;
    const wordError = (err: unknown) => {
        const reason = reasonOf(err);
        return reason && KNOWN_REASONS.includes(reason) ? t(`reasons.${reason}`) : t('reasons.unknown');
    };

    async function reload() {
        const r = await bibleFetch<{ questions: EditorQuestionView[] }>(url);
        setQuestions(r.questions);
    }

    async function submit(e: FormEvent) {
        e.preventDefault();
        if (!elementId || !fieldKey) return;
        setBusy(true);
        setError(null);
        try {
            await bibleFetch(url, { method: 'POST', body: { elementId, fieldKey, text } });
            setText('');
            toast.success(t('queued'));
            await reload();
        } catch (err) {
            setError(wordError(err));
        }
        setBusy(false);
    }

    async function withdraw(id: string) {
        setBusy(true);
        try {
            await bibleFetch(COLLAB_API.editorQuestion(workspaceSlug, bookId, sessionId, id), { method: 'DELETE' });
            toast.success(t('withdrawn'));
            await reload();
        } catch (err) {
            toast.error(wordError(err));
        }
        setBusy(false);
    }

    const waiting = questions.filter((q) => q.status === 'QUEUED').length;
    return (
        <Card className="space-y-default p-6" id="editor-questions" data-testid="editor-questions">
            <div className="space-y-tight">
                <h2 className="text-lg font-semibold text-content-emphasis">{t('title')}</h2>
                <p className="text-sm text-content-muted">{t('description')}</p>
                <p className="text-sm text-content-default" role="status">
                    {waitingAfterEnd > 0 ? t('waitingAfterEnd', { count: waitingAfterEnd }) : t('authorNote', { count: waiting })}
                </p>
                {scope === 'MINE' ? <p className="text-xs text-content-muted">{t('mineOnly')}</p> : null}
            </div>
            {questions.length === 0 ? (
                <p className="text-sm text-content-muted">{t('none')}</p>
            ) : (
                <ul className="space-y-tight">
                    {questions.map((q) => (
                        <li key={q.id} className="space-y-tight rounded-md border border-border-subtle p-3" data-testid={`editor-question-${q.id}`} data-status={q.status}>
                            <div className="flex flex-wrap items-center gap-tight">
                                <StatusBadge variant={q.status === 'QUEUED' ? 'info' : 'neutral'}>{t(`status.${q.status}`)}</StatusBadge>
                                <span className="text-xs text-content-muted">
                                    {nameOf(q.elementId)} · {fieldOf(q.elementId, q.fieldKey)}
                                </span>
                                {q.askedByName ? <span className="text-xs text-content-muted">{t('by', { name: q.askedByName })}</span> : null}
                            </div>
                            <p className="whitespace-pre-wrap text-sm text-content-default">{q.text}</p>
                            {q.canWithdraw ? (
                                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void withdraw(q.id)}>
                                    {t('withdraw')}
                                </Button>
                            ) : null}
                        </li>
                    ))}
                </ul>
            )}
            {canAsk && elements.length > 0 ? (
                <form className="space-y-default" id="editor-question-form" onSubmit={(e) => void submit(e)}>
                    <h3 className="text-sm font-semibold text-content-emphasis">{t('add')}</h3>
                    <FormField label={t('element')}>
                        <Combobox
                            id="editor-question-element"
                            options={elementOptions}
                            selected={elementOptions.find((o) => o.value === elementId) ?? null}
                            setSelected={(o: ComboboxOption | null) => {
                                if (!o) return;
                                setElementId(o.value);
                                setFieldKey(elements.find((x) => x.id === o.value)?.fields[0]?.key ?? null);
                            }}
                            matchTriggerWidth
                        />
                    </FormField>
                    <FormField label={t('field')}>
                        <Combobox id="editor-question-field" options={fieldOptions} selected={fieldOptions.find((o) => o.value === fieldKey) ?? null} setSelected={(o: ComboboxOption | null) => o && setFieldKey(o.value)} matchTriggerWidth />
                    </FormField>
                    <FormField label={t('text')}>
                        <Textarea id="editor-question-text" value={text} rows={3} maxLength={EDITOR_QUESTION_TEXT_MAX} onChange={(e) => setText(e.target.value)} />
                    </FormField>
                    <Button type="submit" variant="primary" id="editor-question-submit" disabled={busy || text.trim() === '' || !fieldKey}>
                        {t('queue')}
                    </Button>
                    {error ? (
                        <p className="text-sm text-content-error" role="alert" data-testid="editor-question-error">
                            {error}
                        </p>
                    ) : null}
                </form>
            ) : null}
        </Card>
    );
}
