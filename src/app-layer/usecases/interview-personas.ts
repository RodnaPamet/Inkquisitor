/**
 * 12.5 (D74): which voices may question which project. A game is questioned by its own four with the Socratic voice, a
 * book by the nine it always had (`personasFor`). Asked by the start of an interview and by a project's defaults.
 */
import type { ProjectMedium } from '@/lib/bible/kinds';
import { ValidationError } from '@/lib/errors/types';
import { personaInMedium } from '@/lib/interview/vocabulary';

/** 400: a voice the medium does not have, in a request or in a project's defaults. Asked before anything is written. */
export function assertPersonasInMedium(medium: ProjectMedium, personaKeys: readonly string[] | null | undefined): void {
    const other = (personaKeys ?? []).find((k) => !personaInMedium(medium, k));
    if (other !== undefined) throw new ValidationError('That interviewer does not question this kind of project.', { reason: 'PERSONA_NOT_FOR_MEDIUM', persona: other, medium });
}
