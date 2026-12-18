/**
 * Which predicate a fact takes, as the three fact prompts (source facts, bible
 * facts, the draft reading) tell the model. One text, so a predicate means the
 * same thing wherever a fact is drawn from and the continuity rules compare
 * like with like. Added after the first real-model runs (2026-12-18) filed a
 * person's aim as PURPOSE, a past cause as EVENT, a road's route as PLACE_TYPE
 * and an occupation with a relationship as one EVENT.
 */
export const FACT_PREDICATE_GUIDE: readonly string[] = [
    '## Which predicate',
    '- ROLE: the part someone plays or the title they hold ("the lock keeper\'s daughter", "the heir"). OCCUPATION: the work they do ("pastry chef", "chief medic", "station commander").',
    '- WANT: what a person wants, seeks or swears to do. PURPOSE: what a group, place or object exists to do; never a person\'s aim.',
    '- LOCATION: where someone or something is, lives, stays or spends time, or where a place lies or runs ("from the coast to the mines"). PLACE_TYPE: what kind of place it is ("a coaching inn", "a refinery station").',
    '- EVENT: something that happens in the passage\'s present. BACKSTORY: something that happened before it and is told as the past ("left because my father was dying").',
    '- APPEARANCE: how someone or something looks or dresses. TRAIT: temperament or character ("stubborn", "speaks rarely"). ABILITY: what someone can or cannot do ("never learned to swim").',
    '- RELATIONSHIP: how someone stands towards another person, group or place ("loved Thomas", "has run the station for six years"). MEMBERSHIP: who belongs to a group or who may join it.',
    '- AGE; POSSESSION (what someone owns or carries); KNOWLEDGE (what someone knows or believes); POWER_BASE (what a group\'s power rests on); RULE (a law of the world or of a place); OTHER when none fits.',
    '- One fact for each thing stated: a sentence that gives an occupation and a relationship is two facts, never one EVENT.',
    '- A sentence that says where someone was while something happened also gives a LOCATION fact ("spent the night on Deck Nine": LOCATION "Deck Nine"), beside the EVENT when the happening matters.',
];

/** How a fact's quote and statement go together, as the validators check them (`groundSentence` against the quote alone). */
export const FACT_QUOTE_RULE =
    '- quote: the exact words that state the WHOLE fact, copied character for character. The statement is checked against the quote (and the subject\'s name) alone, so every word the statement relies on must be inside the quote; quote the whole clause rather than a fragment. A quote the text does not contain discards the fact.';

/**
 * How a fact's object is written. The validators ground the object with the
 * statement, so a word the quote does not hold refuses the fact: the 2026-12-18
 * runs lost "swimming" for "never learned to swim" and "baker" for "worked at the
 * bakery" that way.
 */
export const FACT_OBJECT_RULE =
    '- object: the other element or the value, in a few words taken from the quote as the text writes them ("swim", not "swimming"; "the bakery", not "baker"); an empty string when there is none.';
