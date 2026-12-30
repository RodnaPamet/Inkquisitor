/**
 * THE PLAN OF A TRIAL RUN (Phase 13.2): look at the project, write one small file into it, build it, done. Written by
 * code, for the fake tool alone, so that every step between a plan and its proof can be seen to work before a real tool
 * or a model is there: since 13.3 the copy before a change, and the way back, are among them. The file is ours, says so,
 * and holds nothing of the author's. 13.5 puts a model's turn in its place.
 *
 * A RUN THE AUTHOR ASKED FOR SOMETHING is no trial: a level's grey shape (14.3) is one command, and so is a model made ready
 * (14.4), and that is the whole plan.
 */
import { COMMANDS } from '@/lib/tools/catalogue';
import type { Command } from '@/lib/tools/contract';
import { fakeCommand } from '@/lib/tools/fake';
import type { Planner } from './deps';

const TESTS = 3;
/** The one file of a trial. It is the only one with this id, so a second trial writes over the first one's. */
export const TRIAL_FILE = 'inkquisitor-trial.txt';
const TRIAL_INK_ID = 'inkquisitortrial0001';
const TRIAL_TEXT = 'Written by an Inkquisitor trial run. You can delete this file.\n';
const LOOK: Command = { id: 'project.check', version: 1, args: {}, plan: null };

/** A real tool is looked at and nothing more, unless the author asked for something. */
export const trialPlan: Planner = async ({ fake, asked }, soFar) => {
    const did = (commandId: string): boolean => soFar.some((c) => c.commandId === commandId && c.status === 'EXECUTED');
    if (asked?.do === 'PREPARE') {
        const { assetVersionId, sha256, steps, fbx } = asked;
        return did('asset.prepare') ? null : { id: 'asset.prepare', version: COMMANDS['asset.prepare'].version, args: { assetVersionId, sha256, steps, fbx }, plan: null };
    }
    if (asked) {
        const { documentId, buildPartly, handEdits } = asked;
        return did('level.greybox') ? null : { id: 'level.greybox', version: COMMANDS['level.greybox'].version, args: { documentId, buildPartly, handEdits }, plan: null };
    }
    if (!did('project.check')) return LOOK;
    if (!fake) return null;
    if (!did('fake.write')) return fakeCommand('fake.write', { files: [{ inkId: TRIAL_INK_ID, file: TRIAL_FILE, text: TRIAL_TEXT }] });
    return did('fake.build') ? null : fakeCommand('fake.build', { tests: TESTS });
};
