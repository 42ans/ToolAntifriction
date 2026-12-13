/**
 * Cancellation handling.
 *
 * The dispatch pipeline replaces a successful outcome with `tool call aborted`
 * when the caller cancels after the body ran, and it keeps only the contexts a
 * decision attached. The plugin cannot undo that replacement, so it does the two
 * things that remain inside its reach:
 *
 * - Keep the completed call's own content visible by turning the outcome into a
 *   failed call whose content is the real output plus a cancellation note. The
 *   pipeline replaces only a *successful* accepted outcome, so a block survives.
 * - Name the cancellation source and phase, because all four sources arrive at
 *   the tool as the same `AbortError`.
 */

import { ABORTED_CODE, ABORTED_BEFORE_CODE } from './codes.js'
import { boundSummary, contextMessage } from './messages.js'

/**
 * Read the cancellation cause the agent loop attached to its own signal.
 * @param signal - the execution signal.
 * @returns a source label plus a clause a model can act on.
 */
export function describeCancellation(signal) {
  const reason = signal?.reason
  if (reason === undefined || reason === null) {
    return { kind: 'unknown', text: 'the abort carried no reason' }
  }
  if (typeof reason === 'object' && typeof reason.kind === 'string') {
    switch (reason.kind) {
      case 'user':
        return { kind: 'user', text: 'the user stopped the turn' }
      case 'parent':
        return { kind: 'parent', text: 'an owning agent interrupted this session' }
      case 'disposed':
        return { kind: 'disposed', text: 'the runtime unloaded this session' }
      case 'hook':
        return {
          kind: 'hook',
          text: typeof reason.reason === 'string' && reason.reason.length > 0
            ? `a plugin hook cancelled it: ${reason.reason}`
            : 'a plugin hook cancelled it',
        }
      default:
        return { kind: reason.kind, text: `the runtime cancelled it with cause "${reason.kind}"` }
    }
  }
  if (reason instanceof Error) {
    return { kind: 'error', text: `the runtime aborted it: ${reason.message}` }
  }
  return { kind: 'other', text: 'the runtime aborted it without a recognizable cause' }
}

/** The structured error code on a failed result, when it carries one. */
function failureCode(result) {
  const info = result?.error?.info
  return typeof info?.code === 'string' ? info.code : undefined
}

/** Concatenate the text blocks of a result's content. */
function textOfContent(content) {
  if (!Array.isArray(content)) return ''
  return content
    .filter(block => block?.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
}

/** Carry forward every context another decision or the tool body attached. */
function mergedContexts(own, ...groups) {
  return [own, ...groups.flatMap(group => (Array.isArray(group) ? group : []))]
}

/**
 * Install the cancellation listeners.
 * @param ctx - the plugin context.
 * @param config - validated config.
 */
export function attachCancelPolicy(ctx, config) {
  if (config.cancelPreserveResult !== true && config.cancelExplainCause !== true) return

  ctx.on('tools/post-execute', async (exec, result, next) => {
    const downstream = await next()
    if (downstream.kind !== 'accept') return downstream
    const code = failureCode(result)
    const cancelled = code === ABORTED_CODE || code === ABORTED_BEFORE_CODE
    const aborted = exec.signal?.aborted === true
    // The pipeline replaces a successful accepted outcome after this waterfall,
    // so a success that arrives while cancelled loses its content unless it is
    // converted here.
    const racingCancellation = config.cancelPreserveResult === true
      && aborted
      && result.isError === false
    const reportedCancellation = cancelled && config.cancelExplainCause === true
    if (!racingCancellation && !reportedCancellation) return downstream

    const cause = describeCancellation(exec.signal)
    const beforeDispatch = code === ABORTED_BEFORE_CODE

    if (racingCancellation) {
      const note = beforeDispatch
        ? 'The call was cancelled before it started.'
        : 'The call itself completed before the cancellation reached this turn, so its output is kept here.'
      const guidance = beforeDispatch
        ? ` The cancellation came from ${cause.text}.`
        : ` The cancellation came from ${cause.text}. Nothing else will deliver this output, and repeating the call would repeat any side effect.`
      const content = [
        ...(Array.isArray(result.content) ? result.content : []),
        { type: 'text', text: `\n[cancelled: ${note}${guidance}]` },
      ]
      const context = contextMessage(
        `A \`${exec.name}\` call was cancelled and its completed output was preserved.`
        + ` Cause: ${cause.text}.`
        + ' Treat the output above as the real result of that call.',
        boundSummary(`${exec.name} cancelled, output kept`),
      )
      return {
        kind: 'block',
        feedback: content,
        info: { name: 'AbortError', code: ABORTED_CODE },
        additionalContexts: mergedContexts(context, result.additionalContexts, downstream.additionalContexts),
      }
    }

    const body = beforeDispatch
      ? `A \`${exec.name}\` call was cancelled before the command started. Cause: ${cause.text}. Nothing ran, so a retry is safe once the turn resumes.`
      : `A \`${exec.name}\` call was cancelled while it was running. Cause: ${cause.text}. Work it had already done stays done; verify the target's state before repeating it.`
    const advice = cause.kind === 'user'
      ? 'The user stopped the turn, so waiting to retry is the correct response, not an immediate identical call.'
      : 'The turn ended for a reason outside the user\'s control, so check what reached disk before deciding the next step.'
    return {
      ...downstream,
      additionalContexts: mergedContexts(
        contextMessage(`${body} ${advice}`, boundSummary(`${exec.name} cancelled`)),
        result.additionalContexts,
        downstream.additionalContexts,
      ),
    }
  })
}
