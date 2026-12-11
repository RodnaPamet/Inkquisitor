/**
 * WHO OPERATES INKQUISITOR (Phase 7.4; the owner's facts of 2026-12-10). The controller named on the privacy policy,
 * the party to the terms, and where privacy requests go. One place, read by the public pages (`/privacy`, `/terms`,
 * `/sub-processors`, `/ai-use`) and nothing else; a change here is a change to what those pages say, so it is a
 * reviewed diff. Client-safe: no imports.
 *
 * `privacyEmail` is the owner's to create (an operator action, `docs/implementation-notes/2026-12-10-7.4-docs.md`).
 */
export const OPERATOR = Object.freeze({
    /** The operator's legal name, in English and as registered. */
    name: 'Inflect EOOD',
    registeredName: 'Инфлект ЕООД',
    /** What kind of company it is, in words. */
    form: 'a single-member limited liability company registered in Bulgaria',
    /** The Bulgarian Unified Identification Code (ЕИК) and the VAT number. */
    uic: '208694564',
    vat: 'BG208694564',
    /** The registered address, one line. */
    address: 'Tsacho Shishkov St. 52, Ent. A, Fl. 6, Apt. 15, Lovech 5500, Bulgaria',
    /** The product's own domain. */
    domain: 'prosveta.club',
    /** Where every privacy request goes (a data subject's rights, a question about this policy). */
    privacyEmail: 'privacy@prosveta.club',
});

/**
 * The Bulgarian supervisory authority (GDPR Art. 77): the Commission for Personal Data Protection (Комисия за защита
 * на личните данни, CPDP).
 */
export const SUPERVISORY_AUTHORITY = Object.freeze({
    name: 'Commission for Personal Data Protection (CPDP)',
    registeredName: 'Комисия за защита на личните данни',
    address: '2 Prof. Tsvetan Lazarov Blvd., Sofia 1592, Bulgaria',
    website: 'https://www.cpdp.bg',
});

/** The help site, for authors (`docs/user/`, published by `.github/workflows/docs-site.yml`). */
export const HELP_SITE_URL = 'https://rodnapamet.github.io/Inkquisitor/';
