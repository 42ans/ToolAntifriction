/**
 * Cancellation handling.
 *
 * The dispatch pipeline replaces a successful outcome with `tool call aborted`
 * when the caller cancels, and that replacement drops the completed call's
 * content. The plugin reaches both sides of that replacement:
 *
 * - `tools/execute` wraps the tool body, so the successful outcome is visible
 *   there before the pipeline can discard it.
 * - `tools/post-execute` runs after the replacement and before the final cancel
 *   check. Returning a block there keeps the output, because the pipeline only
 *   replaces a *successful* accepted outcome.
 *
 * Together they put the real output back in front of the model and name the
 * cancellation source, which every source otherwise reports as the same
 * `AbortError`.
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
    return { kind: 'unknown', text: 'the abort carried no stated cause' }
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
    // An AbortError DOMException means the signal was aborted without a stated
    // cause, which differs from a failure that happened to abort the call.
    if (reason.name === 'AbortError') {
      return { kind: 'unknown', text: 'the abort carried no stated cause' }
    }
    return { kind: 'error', text: `the runtime aborted it: ${reason.message}` }
  }
  return { kind: 'other', text: 'the runtime aborted it without a recognizable cause' }
}

/** The structured error code on a failed result, when it carries one. */
function failureCode(result) {
  const info = result?.error?.info
  return typeof info?.code === 'string' ? info.code : undefined
}

/** Carry forward every context another decision or the tool body attached. */
function mergedContexts(own, ...groups) {
  return [own, ...groups.flatMap(group => (Array.isArray(group) ? group : []))]
}

/** Whether a result is the pipeline's own cancellation outcome. */
function isCancellationResult(result) {
  const code = failureCode(result)
  return code === ABORTED_CODE || code === ABORTED_BEFORE_CODE
}

/**
 * Keep every successful outcome reachable until its call finishes, so the one
 * the pipeline replaces with a cancellation is still available afterwards.
 * @param ctx - the plugin context.
 * @param outcomes - the store the post-execute listener reads.
 */
function attachOutcomeStore(ctx, outcomes) {
  ctx.on('tools/execute', async (exec, next) => {
    const result = await next()
    if (result !== null && typeof result === 'object' && result.isError !== true) {
      outcomes.set(exec, result)
    }
    return result
  })
}

/**
 * Install the cancellation listeners.
 * @param ctx - the plugin context.
 * @param config - validated config.
 */
export function attachCancelPolicy(ctx, config) {
  if (config.cancelPreserveResult !== true && config.cancelExplainCause !== true) return

  /** The successful outcome of each dispatch, taken before the pipeline can replace it. */
  const outcomes = new WeakMap()
  if (config.cancelPreserveResult === true) attachOutcomeStore(ctx, outcomes)

  ctx.on('tools/post-execute', async (exec, result, next) => {
    const downstream = await next()
    if (downstream.kind !== 'accept') return downstream

    const cancelled = isCancellationResult(result)
    const callerCancelled = exec.signal?.aborted === true
    const beforeDispatch = failureCode(result) === ABORTED_BEFORE_CODE
    const completed = outcomes.get(exec)
    // A call whose body finished keeps its output even though the pipeline has
    // already replaced the success. This is the only place the two facts meet.
    const preserved = config.cancelPreserveResult === true
      && completed !== undefined
      && (cancelled || callerCancelled)
    const reported = cancelled && config.cancelExplainCause === true
    if (!preserved && !reported) return downstream

    const cause = describeCancellation(exec.signal)

    if (preserved) {
      const note = beforeDispatch
        ? 'The call was cancelled before it started; the output below belongs to an earlier completed run of it.'
        : 'The call itself completed before the cancellation reached this turn, so its output is kept here.'
      const guidance = ` The cancellation came from ${cause.text}.`
        + ' The call still counts as aborted. Nothing else will deliver this output, and repeating the call would repeat any side effect.'
      const content = [
        ...(Array.isArray(completed.content) ? completed.content : []),
        { type: 'text', text: `\n[cancelled: ${note}${guidance}]` },
      ]
      return {
        kind: 'block',
        feedback: content,
        info: { name: 'AbortError', code: failureCode(result) ?? ABORTED_CODE },
        additionalContexts: mergedContexts(
          contextMessage(
            `A \`${exec.name}\` call was cancelled after it completed.`
            + ` Cause: ${cause.text}.`
            + ' Treat the output above as the real result of that call.',
            boundSummary(`${exec.name} cancelled, output kept`),
          ),
          completed.additionalContexts,
          result.additionalContexts,
          downstream.additionalContexts,
        ),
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
