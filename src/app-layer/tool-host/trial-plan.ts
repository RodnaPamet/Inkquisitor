/**
 * THE PLAN OF A TRIAL RUN (Phase 13.2): look at the project, then build it, then done. Written by code, for the fake tool
 * alone, so that every step between a plan and its proof can be seen to work before a real tool or a model is there. It
 * asks for no checkpoint, because nothing can take one yet (13.3). 13.5 puts a model's turn in its place.
 */
import type { Command } from '@/lib/tools/contract';
import { fakeCommand } from '@/lib/tools/fake';
import type { Planner } from './deps';

const TESTS = 3;
const LOOK: Command = { id: 'project.check', version: 1, args: {}, plan: null };

export const trialPlan: Planner = async (_run, soFar) => {
    const did = (commandId: string): boolean => soFar.some((c) => c.commandId === commandId && c.status === 'EXECUTED');
    if (!did('project.check')) return LOOK;
    return did('fake.build') ? null : fakeCommand('fake.build', { tests: TESTS });
};
