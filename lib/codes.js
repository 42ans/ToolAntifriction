/**
 * Structured error codes this bundle reads.
 *
 * These are the identities the harness attaches to a tool outcome. They are
 * stable strings, unlike the human sentence beside them, so the checks here key
 * on the code and never on prose.
 */

/** The tool body started and the caller cancelled before the result settled. */
export const ABORTED_CODE = 'ABORTED'

/** The caller cancelled before the tool body was invoked. */
export const ABORTED_BEFORE_CODE = 'ABORTED_BEFORE_DISPATCH'
