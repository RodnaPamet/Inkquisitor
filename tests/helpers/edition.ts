import type { EditionVariables } from '@/lib/edition';

/** The three edition variables, unset: the online edition. For a test that builds an environment record by hand. */
export const ONLINE: EditionVariables = { INKQUISITOR_EDITION: undefined, INKQUISITOR_LOCAL_TEST_LANE: undefined, INKQUISITOR_PACKAGED: undefined };

/** The local edition as a person runs it. */
export const LOCAL: EditionVariables = { ...ONLINE, INKQUISITOR_EDITION: 'local' };

/** The local edition's own test lane. */
export const LOCAL_LANE: EditionVariables = { ...LOCAL, INKQUISITOR_LOCAL_TEST_LANE: '1' };
