/**
 * THE STORED KEYS KEEP THE SURFACE FORM (D104). The irregular verb fold is for grounding and the polarity check only.
 * Every key that is stored and compared across releases is built from the unfolded tokens: a fact's claim parts (and
 * so its claim key, under the one-live-claim index), a question's dedupe tokens (and so its keyed dedupe hash), a draft
 * fact's claim key and its claim as the scene says it, and the continuity rules' propositions (`polarisedTokens`). Were
 * any of them folded, "Kiri took the jar" and "Kiri takes the jar" would become one claim, and a row written before
 * this change would no longer meet the same claim written after it.
 */
import { claimParts } from '@/lib/facts/dedupe';
import { claimKey } from '@/lib/facts/claim-key';
import { dedupeTokens, questionContentKey } from '@/lib/interview/dedupe';
import { questionDedupeKey } from '@/lib/interview/dedupe-key';
import { draftClaimAsSaid, draftClaimKey } from '@/lib/draft-facts/keys';
import { groundSentence } from '@/lib/interview/text';
import { polarisedTokens } from '@/lib/text/negation';

const TOOK = 'Kiri took the jar';
const TAKES = 'Kiri takes the jar';
const claim = (statement: string) => ({ predicate: 'OTHER', subjectElementId: 'el1', objectLiteral: null, statement });
const owner = { kind: 'BIBLE_VERSION', id: 'el1' } as const;

it('the case is real: grounding meets the two statements (folded), so only the keys tell them apart', () => {
    expect(groundSentence(TOOK, [TAKES]).supported).toBe(true);
    expect(groundSentence(TAKES, [TOOK]).supported).toBe(true);
});

it('a fact’s claim parts and claim key keep "took"', () => {
    const took = claimParts(owner, claim(TOOK));
    expect(took).toContain('kiri took jar');
    expect(took).not.toEqual(claimParts(owner, claim(TAKES)));
    expect(claimKey('ws_1', took)).not.toBe(claimKey('ws_1', claimParts(owner, claim(TAKES))));
});

it('a question’s dedupe tokens and its keyed dedupe hash keep "took"', () => {
    const ctx = { elementNames: new Map<string, string>() };
    const took = dedupeTokens({ elementId: 'el1', text: `${TOOK}?` }, ctx);
    const takes = dedupeTokens({ elementId: 'el1', text: `${TAKES}?` }, ctx);
    expect(took).toContain('took');
    expect(took).not.toContain('take');
    expect(questionContentKey(took)).not.toBe(questionContentKey(takes));
    expect(questionDedupeKey('ws_1', took)).not.toBe(questionDedupeKey('ws_1', takes));
});

it('a draft fact’s claim key and its claim as the scene says it keep "took"', () => {
    const took = { ...claim(TOOK), subjectName: 'Kiri' };
    const takes = { ...claim(TAKES), subjectName: 'Kiri' };
    expect(draftClaimAsSaid('s1', took)).toContain('kiri took jar');
    expect(draftClaimAsSaid('s1', took)).not.toBe(draftClaimAsSaid('s1', takes));
    expect(draftClaimKey('ws_1', 's1', took)).not.toBe(draftClaimKey('ws_1', 's1', takes));
});

it('the continuity rules’ propositions keep "took"', () => {
    expect([...polarisedTokens(TOOK).keys()]).toEqual(['kiri', 'took', 'jar']);
    expect([...polarisedTokens(TAKES).keys()]).toEqual(['kiri', 'take', 'jar']);
});
