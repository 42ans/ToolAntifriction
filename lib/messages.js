/**
 * Context-message construction.
 *
 * A plugin cannot import `@deepseek-ai/dsh-llm`, so the message a decision
 * carries is built structurally: a user-role message with a fresh identity and
 * a producer source this package owns. The source kind is a label the session
 * renders as plugin-attributed context rather than as a user prompt, and an
 * unrecognised kind falls through every consumer that does not know it.
 */

import { randomUUID } from 'node:crypto'

/** The producer source stamped on every context this bundle injects. */
const SOURCE_KIND = 'antifriction'

/**
 * Build one plugin-attributed user message.
 * @param text - the model-facing text.
 * @param summary - an optional one-line account for a notice-form context.
 * @returns a frozen-plain user message ready for `additionalContexts`.
 */
export function contextMessage(text, summary) {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: summary === undefined
      ? { kind: SOURCE_KIND }
      : { kind: SOURCE_KIND, form: 'notice', summary },
  }
}

/**
 * Bound a one-line account to the notice-form budget the session enforces.
 * @param summary - the account text.
 * @returns the account, ellipsized past the bound.
 */
export function boundSummary(summary) {
  const MAX = 120
  return summary.length <= MAX ? summary : `${summary.slice(0, MAX - 1)}…`
}
