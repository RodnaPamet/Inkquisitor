/**
 * THE WORDS OF A STUDY (Phase 17.1; D81, D82): what a study, its declaration and its evidence may hold, the bounds, and
 * every refusal by code. Client-safe: it imports the matrix's names and nothing else. Each list here is mirrored by a
 * CHECK in the migration (`tests/unit/game/evidence-vocabulary.test.ts` holds them equal), never by an enum.
 *
 * NEVER PRINTED, anywhere a study is worded: legal, safe, cleared, copyright-free, clean-room certified
 * (`NEVER_PRINTED`; whole words, a test reads the catalogue). The product records an answer. It cannot check it, and
 * it does not say that something is allowed by law.
 */
import type { StudyAct, StudyBasis } from './rights';

/** PLAY: the author plays and writes. FILES: a tool opens files of the author's own game (17.5). */
export const STUDY_MODES = ['PLAY', 'FILES'] as const;
export type StudyMode = (typeof STUDY_MODES)[number];

/** STALE: a listed file's hash or the game's version changed since the declaration; no tool runs until it is made again. */
export const STUDY_STATES = ['OPEN', 'STALE', 'CLOSED'] as const;
export type StudyState = (typeof STUDY_STATES)[number];

export const RIGHTS_HOLDERS = ['ME', 'MY_COMPANY', 'SOMEONE_ELSE'] as const;
export type RightsHolder = (typeof RIGHTS_HOLDERS)[number];

/** What the author says of the game's protection, its anti-cheat and its online part. What a scan finds stands beside it, and the stricter wins. */
export const TARGET_ANSWERS = ['YES', 'NO', 'UNKNOWN'] as const;
export type TargetAnswer = (typeof TARGET_ANSWERS)[number];

/** Whether the game's terms bar analysis, as the author read them. YES refuses every tool act (`TERMS_BAR_ANALYSIS`); NO and NOT_STATED change nothing. */
export const TERMS_ANSWERS = ['YES', 'NO', 'NOT_STATED'] as const;
export type TermsAnswer = (typeof TERMS_ANSWERS)[number];

/** Where the author is. It unlocks nothing: outside the EU a play study shows a notice. */
export const STUDY_COUNTRIES = ['BULGARIA', 'OTHER_EU', 'US', 'OTHER'] as const;
export type StudyCountry = (typeof STUDY_COUNTRIES)[number];

export const UNIT_STATES = ['READ', 'CUT'] as const;
export type UnitState = (typeof UNIT_STATES)[number];

export const CLAIM_MAKERS = ['AUTHOR', 'MODEL', 'TOOL'] as const;
export type ClaimMaker = (typeof CLAIM_MAKERS)[number];

export const CLAIM_DECISIONS = ['PENDING', 'KEPT', 'REJECTED'] as const;
export type ClaimDecision = (typeof CLAIM_DECISIONS)[number];

export const RUN_STATES = ['QUEUED', 'RUNNING', 'STOPPED', 'FAILED', 'DONE'] as const;
export type RunState = (typeof RUN_STATES)[number];

// ── The play interview (17.2) ──

/** QUESTIONS: a sitting of `questionsMax` questions (5..30); UNTIL_STOPPED: until the author stops it. */
export const SESSION_LENGTH_MODES = ['QUESTIONS', 'UNTIL_STOPPED'] as const;
export type SessionLengthMode = (typeof SESSION_LENGTH_MODES)[number];
export const SESSION_QUESTIONS_MIN = 5;
export const SESSION_QUESTIONS_MAX = 30;
/** A sitting that runs until it is stopped still ends here: a sitting is an evening, not a log. */
export const SESSION_UNTIL_STOPPED_MAX = 80;

/** STOPPED: the author stopped it; DONE: its length was reached, or nothing was left to ask. */
export const SESSION_STATES = ['OPEN', 'STOPPED', 'DONE'] as const;
export type SessionState = (typeof SESSION_STATES)[number];

export const ASK_STATES = ['ASKED', 'ANSWERED', 'SKIPPED'] as const;
export type AskState = (typeof ASK_STATES)[number];

export const SESSIONS_PER_STUDY_MAX = 200;
export const ASKS_PER_STUDY_MAX = 2_000;
/** Spans of a note the author marked as the game's own words, or as someone else's. */
export const MARKED_SPANS_MAX = 20;
/** A quote of published writing (a guide, a review, an interview) is at most this many words: someone else's words. */
export const PUBLISHED_QUOTE_WORDS_MAX = 25;
/** What a picture the author keeps elsewhere may be pointed at by: a time in the play, or the file's name. */
export const PICTURE_POINTER_MAX = 200;
/** An experiment is done three times. */
export const EXPERIMENT_TRIES = 3;

/** The refusals of the play interview, beside the rights' and the bounds': 400s and 409s, each worded under `game.study.play.refusals`. */
export const PLAY_REFUSALS = [
    'SESSION_OPEN',
    'SESSION_ENDED',
    'QUESTION_ANSWERED',
    'QUOTE_NOT_IN_NOTE',
    'NUMBER_INCOMPLETE',
    'SLOT_UNKNOWN',
    'SLOT_KIND_NOT_ACCEPTED',
    'SLOT_REQUIRED',
    'MOVE_UNKNOWN',
    'SAME_TAKES_AND_GIVES',
    'QUOTE_TOO_SHORT',
    'SESSION_LENGTH_INVALID',
    'SESSION_DATE_AHEAD',
    'NOT_A_NOTE',
    'NOTE_CORRECTED',
    'QUOTE_TOO_LONG',
    'ADDRESS_INVALID',
    'EXPERIMENT_NOT_OFFERED',
    'EXPERIMENT_DONE',
    'CLAIM_DECIDED',
    'UNIT_UNKNOWN',
    'NOTHING_TO_ASK',
] as const;
export type PlayRefusal = (typeof PLAY_REFUSALS)[number];

// ── Bounds. A cut is named (`truncated`), never silent. ──
export const STUDIES_PER_WORKSPACE_MAX = 40;
export const ITEMS_PER_STUDY_MAX = 5_000;
export const CLAIMS_PER_STUDY_MAX = 2_000;
export const UNITS_PER_STUDY_MAX = 200;
/** A study keeps its declarations; the newest counts. Past this the oldest stay and no new one is taken. */
export const DECLARATIONS_PER_STUDY_MAX = 200;
export const STUDY_TITLE_MAX = 200;
export const STUDY_LINE_MAX = 120;
export const UNIT_NAME_MAX = 120;
export const EVIDENCE_TEXT_MAX = 8_000;
/** Files a declaration lists (17.5 fills them). */
export const DECLARED_FILES_MAX = 2_000;
export const DECLARED_PARTS_MAX = 100;

/**
 * THE REFUSALS (`details.reason`; section 7.2 of the settlement, then STUDY_LOCAL_ONLY and TERMS_BAR_ANALYSIS, the
 * owner's of 2026-12-30: terms that bar analysis refuse every tool act), each worded on its own in
 * `messages/game/en.json` under `game.study.refusals`. No workspace setting overrides one. The CARD_ codes are the
 * concept-card gate's (17.4); they are named here so that the list is whole from the first day.
 */
export const STUDY_REFUSALS = [
    'RIGHTS_BASIS_MISSING',
    'RIGHTS_BASIS_MISMATCH',
    'RIGHTS_ACT_NOT_ALLOWED',
    'RIGHTS_AWAITS_OWNER',
    'RIGHTS_AWAITS_COUNSEL',
    'PERMISSION_OUT_OF_SCOPE',
    'PERMISSION_EXPIRED',
    'DECLARATION_STALE',
    'COPY_NOT_LAWFUL',
    'DUTY_NOT_TO_LOOK',
    'TARGET_PROTECTED',
    'TARGET_PROTECTION_UNKNOWN',
    'TARGET_ANTI_CHEAT',
    'TARGET_ONLINE',
    'TARGET_CONSOLE_IMAGE',
    'ASSET_EXTRACTION_REFUSED',
    'TOOL_NOT_VERIFIED',
    'CARD_SHAPE_INVALID',
    'CARD_HOLDS_CODE',
    'CARD_COPIES_WORDS',
    'CARD_NAMES_SOURCE',
    'CARD_HOLDS_TABLE',
    'CARD_NOT_REVIEWED',
    'STUDY_LOCAL_ONLY',
    'TERMS_BAR_ANALYSIS',
] as const;
export type StudyRefusal = (typeof STUDY_REFUSALS)[number];

/** A bound was reached, or the study is over: ours, beside the settlement's list. */
export const STUDY_BOUND_REFUSALS = ['STUDIES_FULL', 'STUDY_FULL', 'STUDY_CLOSED'] as const;
export type StudyBoundRefusal = (typeof STUDY_BOUND_REFUSALS)[number];

/** What a refusal carries beside its code: names of the matrix, never a word of the game. */
export interface StudyRefusalDetails {
    reason: StudyRefusal;
    basis?: StudyBasis;
    act?: StudyAct;
}

/** Words no page, message or help text about a study prints. Matched as whole words, case folded. */
export const NEVER_PRINTED = ['legal', 'safe', 'cleared', 'copyright-free', 'clean-room certified'] as const;

/** `<app data>/evidence/<folderId>/`: the first folder's name. Outside any game project; left out of every backup by name. */
export const EVIDENCE_FOLDER = 'evidence';
