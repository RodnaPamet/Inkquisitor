/**
 * Phase 7.3 (D46): the client-safe pieces of collaboration — presence's store and heartbeat, the token read from a
 * URL fragment, the invitation email (what it may carry), the comment sanitiser and the owner-decision constants.
 */
import { MemoryPresenceStore, heartbeat, presenceKey, type PresenceStore } from '@/lib/collaboration/presence-store';
import { tokenFromHash } from '@/lib/collaboration/api-client';
import { inviteEmail } from '@/lib/email/templates';
import { commentBodyTooLong, sanitiseCommentBody } from '@/lib/collaboration/storage';
import {
    BETA_READER_MAY_COMMENT,
    COLLABORATOR_KINDS,
    COLLABORATOR_ROLE,
    COMMENT_BODY_MAX,
    CO_AUTHOR_MAY_EXPORT,
    CO_AUTHOR_MAY_EXPORT_BIBLE,
    CO_AUTHOR_MAY_READ_SERIES,
    EDITOR_QUESTIONS_COUNT_AGAINST_PLAN,
    INVITE_BURNS_ON_MISMATCH,
    INVITE_INVITER_NAME_MAX,
    PRESENCE_HEARTBEAT_MS,
    PRESENCE_TTL_MS,
    PRESENCE_VIEWERS_MAX,
    SAMPLE_BOOK_SHAREABLE,
    SHARE_INCLUDE_RELATION_NOTES_DEFAULT,
    SHARE_INCLUDE_STICKY_NOTES_DEFAULT,
    SHARE_LINKS_FEATURE,
    isCollaboratorKind,
} from '@/lib/collaboration/vocabulary';
import { permissionsFor } from '@/lib/permissions';
import { planAllows } from '@/lib/billing/plans';

describe('presence', () => {
    it('answers the other viewers, never the caller, and forgets a viewer after the TTL', async () => {
        const store = new MemoryPresenceStore();
        const key = presenceKey('ws', 'book', 'element:e1');
        expect(await heartbeat(key, 'alice', { store, now: 1_000 })).toEqual({ others: [], more: false });
        expect(await heartbeat(key, 'bob', { store, now: 2_000 })).toEqual({ others: ['alice'], more: false });
        expect((await heartbeat(key, 'alice', { store, now: 3_000 })).others).toEqual(['bob']);
        // Bob said nothing for longer than the TTL: gone.
        expect((await heartbeat(key, 'alice', { store, now: 2_000 + PRESENCE_TTL_MS + 1 })).others).toEqual([]);
    });

    it('keeps subjects apart', async () => {
        const store = new MemoryPresenceStore();
        await heartbeat(presenceKey('ws', 'book', 'scene:s1'), 'alice', { store, now: 1 });
        expect((await heartbeat(presenceKey('ws', 'book', 'scene:s2'), 'bob', { store, now: 2 })).others).toEqual([]);
        expect((await heartbeat(presenceKey('ws', 'other', 'scene:s1'), 'bob', { store, now: 2 })).others).toEqual([]);
    });

    it('lists at most PRESENCE_VIEWERS_MAX others and says there were more', async () => {
        const store = new MemoryPresenceStore();
        const key = presenceKey('ws', 'book', 'map:RELATIONSHIP');
        for (let i = 0; i < PRESENCE_VIEWERS_MAX + 3; i++) await heartbeat(key, `u${i}`, { store, now: 10 + i });
        const seen = await heartbeat(key, 'me', { store, now: 100 });
        expect(seen.others).toHaveLength(PRESENCE_VIEWERS_MAX);
        expect(seen.others).not.toContain('me');
        expect(seen.more).toBe(true);
    });

    it('a store that fails answers nobody else: presence never gates a page', async () => {
        const broken: PresenceStore = { kind: 'redis', beat: async () => { throw new Error('down'); } };
        expect(await heartbeat('k', 'me', { store: broken })).toEqual({ others: [], more: false });
    });

    it('the heartbeat comes well inside the TTL', () => {
        expect(PRESENCE_HEARTBEAT_MS * 2).toBeLessThan(PRESENCE_TTL_MS);
    });

    it('a key carries ids only', () => {
        expect(presenceKey('w1', 'b1', 'scene:s1')).toBe('w1:b1:scene:s1');
    });
});

describe('tokenFromHash', () => {
    const token = 'A'.repeat(21) + '_-' + 'b'.repeat(20);
    it('reads the 43-character token from the fragment', () => {
        expect(tokenFromHash(`#t=${token}`)).toBe(token);
        expect(tokenFromHash(`#x=1&t=${token}`)).toBe(token);
    });
    it('refuses anything else', () => {
        expect(tokenFromHash('')).toBeNull();
        expect(tokenFromHash('#t=short')).toBeNull();
        expect(tokenFromHash(`#t=${token}x`)).toBeNull();
        expect(tokenFromHash(`#t=${token.slice(0, 42)}!`)).toBeNull();
        expect(tokenFromHash(`#nt=${token}`)).toBeNull();
    });
});

describe('the invitation email', () => {
    it('names its inviter, cleaned to one line and escaped (D46 answer 6)', () => {
        const url = 'https://app.example.test/invite#t=' + 'z'.repeat(43);
        const mail = inviteEmail('a@example.test', { inviteUrl: url, days: 7, inviterName: 'Ada <b>Love</b>\u202Elace\r\nBcc: x' });
        expect(mail.subject).toBe('Ada <b>Love</b>lace Bcc: x invited you to collaborate on Inkquisitor');
        expect(mail.subject).not.toMatch(/[\r\n]/);
        expect(mail.html).toContain('Ada &lt;b&gt;Love&lt;/b&gt;lace');
        expect(mail.html).not.toContain('<b>');
        expect(mail.text).toContain('Ada <b>Love</b>lace Bcc: x invited this address');
    });
    it('cuts a long name between grapheme clusters, and leaves out one that reads as a link', () => {
        const long = inviteEmail('a@example.test', { inviteUrl: 'https://x.test/invite#t=1', days: 7, inviterName: '👩‍👩‍👧'.repeat(100) });
        expect([...new Intl.Segmenter().segment(long.subject.split(' invited')[0])].length).toBeLessThanOrEqual(INVITE_INVITER_NAME_MAX + 1);
        for (const name of ['evil.example', 'https://x.test', 'ada@example.test', '   ', null]) {
            const mail = inviteEmail('a@example.test', { inviteUrl: 'https://x.test/invite#t=1', days: 7, inviterName: name });
            expect(mail.subject).toBe('You have been invited to collaborate on Inkquisitor');
        }
    });
    it('carries the link and the days, and nothing else of the workspace', () => {
        const url = 'https://app.example.test/invite#t=' + 'z'.repeat(43);
        const mail = inviteEmail('reader@example.test', { inviteUrl: url, days: 7.9 });
        expect(mail.to).toBe('reader@example.test');
        expect(mail.text).toContain(url);
        expect(mail.html).toContain(url);
        expect(mail.text).toContain('7');
        // The token rides in the fragment, never in a query string a server could log.
        expect(url.indexOf('?')).toBe(-1);
    });
    it('never says fewer than one day', () => {
        expect(inviteEmail('a@example.test', { inviteUrl: 'https://x.test/invite#t=1', days: 0.2 }).text).toMatch(/\b1\b/);
    });
});

describe('comment bodies', () => {
    it('are sanitised to plain paragraphs', () => {
        expect(sanitiseCommentBody('<script>alert(1)</script>Is she <b>older</b>?')).toBe('Is she older?');
        expect(sanitiseCommentBody('   ')).toBe('');
    });
    it('are bounded after sanitising', () => {
        expect(commentBodyTooLong('a'.repeat(COMMENT_BODY_MAX))).toBe(false);
        expect(commentBodyTooLong('a'.repeat(COMMENT_BODY_MAX + 1))).toBe(true);
    });
});

describe('collaborator kinds and the owner questions', () => {
    it('each kind has one role: a co-author writes, the others read', () => {
        expect(COLLABORATOR_KINDS.map((k) => COLLABORATOR_ROLE[k])).toEqual(['EDITOR', 'READER', 'READER']);
        expect(isCollaboratorKind('EDITOR')).toBe(true);
        expect(isCollaboratorKind('OWNER')).toBe(false);
    });

    it('the permissions follow the owner\'s answers (2026-12-10)', () => {
        // Answer 1: a beta reader comments and never resolves.
        expect(BETA_READER_MAY_COMMENT).toBe(true);
        expect(permissionsFor('READER', 'BETA_READER').comments.write).toBe(true);
        expect(permissionsFor('READER', 'BETA_READER').comments.resolve).toBe(false);
        // Answers 5, 11 and 12: a co-author exports and reads the series; the other kinds do neither.
        expect(CO_AUTHOR_MAY_EXPORT && CO_AUTHOR_MAY_EXPORT_BIBLE && CO_AUTHOR_MAY_READ_SERIES).toBe(true);
        expect(permissionsFor('EDITOR', 'CO_AUTHOR').books.export).toBe(true);
        expect(permissionsFor('EDITOR', 'CO_AUTHOR').bible.export).toBe(true);
        expect(permissionsFor('EDITOR', 'CO_AUTHOR').series.view).toBe(true);
        expect(permissionsFor('EDITOR', 'CO_AUTHOR').workspace.export).toBe(false);
        for (const kind of ['EDITOR', 'BETA_READER'] as const) {
            const p = permissionsFor('READER', kind);
            expect([p.books.export, p.bible.export, p.series.view, p.workspace.shared]).toEqual([false, false, false, false]);
        }
        expect(INVITE_BURNS_ON_MISMATCH).toBe(false);
        // Answer 9: an editor question counts against the plan's monthly meter (read by the editor round).
        expect(EDITOR_QUESTIONS_COUNT_AGAINST_PLAN).toBe(true);
        expect(SAMPLE_BOOK_SHAREABLE).toBe(false);
        // Answer 3: both share flags are off unless the owner ticks them.
        expect(SHARE_INCLUDE_RELATION_NOTES_DEFAULT).toBe(false);
        expect(SHARE_INCLUDE_STICKY_NOTES_DEFAULT).toBe(false);
    });

    it('share links are the Author and Pro plans\' own feature (answer 2), invitations stay Pro', () => {
        expect([planAllows('FREE', SHARE_LINKS_FEATURE), planAllows('AUTHOR', SHARE_LINKS_FEATURE), planAllows('PRO', SHARE_LINKS_FEATURE)]).toEqual([false, true, true]);
        expect([planAllows('AUTHOR', 'COLLABORATORS'), planAllows('PRO', 'COLLABORATORS')]).toEqual([false, true]);
    });
});
