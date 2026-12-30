'use client';

/**
 * THE VISIBLE HALF OF A QUESTION (lifted from `QuestionCard`, Phase 17.2): the card, its header line, what it asks
 * about and the question itself, with whatever answers it as children. Plain props, no API client and no message
 * catalogue: the interview's `QuestionCard` and the play interview's `PlayQuestionCard` each bring their own words and
 * their own way of saving, so a note about someone else's game never goes through the interview's API.
 */
import { forwardRef, type ReactNode } from 'react';
import { Card } from '@/components/ui/card';

export interface QuestionFrameProps {
    /** The id the question's text carries; the card is labelled by it. */
    headingId: string;
    /** "Question 3", already worded. */
    label: string;
    /** Badges after the label. */
    badges?: ReactNode;
    /** At the end of the header line: the answer's state. */
    status?: ReactNode;
    /** What it asks about, already worded; nothing when it is about the play itself. */
    about?: string;
    text: string;
    /** PLAIN a sentence, PASSAGE a quoted passage, WITHHELD words in place of what may not be shown. */
    textStyle?: 'PLAIN' | 'PASSAGE' | 'WITHHELD';
    /** The question text's own test id, where a page needs one. */
    textTestId?: string;
    testId: string;
    /** `data-*` attributes of the card. */
    data?: Readonly<Record<`data-${string}`, string>>;
    children?: ReactNode;
}

export const QuestionFrame = forwardRef<HTMLDivElement, QuestionFrameProps>(function QuestionFrame({ headingId, label, badges, status, about, text, textStyle = 'PLAIN', textTestId, testId, data, children }, ref) {
    return (
        <Card ref={ref} role="group" aria-labelledby={headingId} className="space-y-default p-5 focus-within:border-border-emphasis" data-testid={testId} tabIndex={-1} {...data}>
            <div className="flex flex-wrap items-center gap-tight text-xs text-content-muted">
                <span className="font-semibold text-content-emphasis">{label}</span>
                {badges}
                {status ? <span className="ml-auto">{status}</span> : null}
            </div>
            {about ? <p className="text-xs text-content-muted">{about}</p> : null}
            {textStyle === 'WITHHELD' ? (
                <p id={headingId} className="text-base italic text-content-muted" data-testid={textTestId}>
                    {text}
                </p>
            ) : textStyle === 'PASSAGE' ? (
                <blockquote id={headingId} className="whitespace-pre-wrap border-l-2 border-border-default pl-3 text-base text-content-emphasis" data-testid={textTestId}>
                    {text}
                </blockquote>
            ) : (
                <p id={headingId} className="whitespace-pre-wrap text-base font-medium text-content-emphasis" data-testid={textTestId}>
                    {text}
                </p>
            )}
            {children}
        </Card>
    );
});
