import assert from 'node:assert/strict'
import test from 'node:test'

import { attachCancelPolicy, describeCancellation } from '../lib/cancel.js'

const ABORTED = { name: 'AbortError', code: 'ABORTED' }
const ABORTED_BEFORE = { name: 'AbortError', code: 'ABORTED_BEFORE_DISPATCH' }

/** A PowerShell result a completed call would have produced. */
const REAL_OUTPUT = {
  isError: false,
  content: [{ type: 'text', text: 'reached\n[exit code: 0]' }],
  value: { exitCode: 0 },
}

/** The result the pipeline substitutes once the caller has cancelled. */
function abortedResult(info = ABORTED) {
  return {
    isError: true,
    content: [{ type: 'text', text: 'Error: tool call aborted' }],
    error: { message: 'tool call aborted', info },
  }
}

/** A context stand-in capturing the listeners the policy installs. */
function hookCtx() {
  const listeners = []
  return {
    listeners,
    ctx: {
      on(name, listener) {
        listeners.push({ name, listener })
        return () => {}
      },
    },
  }
}

/** Index the installed listeners by event name. */
function byName(listeners) {
  return {
    execute: listeners.find(entry => entry.name === 'tools/execute')?.listener,
    post: listeners.find(entry => entry.name === 'tools/post-execute')?.listener,
  }
}

/** Run the post-execute listener against the default accept decision. */
async function post(listener, exec, result) {
  return listener(exec, result, async () => ({ kind: 'accept' }))
}

test('every cancellation source is named', () => {
  assert.equal(describeCancellation(AbortSignal.abort({ kind: 'user' })).kind, 'user')
  assert.equal(describeCancellation(AbortSignal.abort({ kind: 'parent' })).kind, 'parent')
  assert.equal(describeCancellation(AbortSignal.abort({ kind: 'disposed' })).kind, 'disposed')
  assert.equal(describeCancellation(AbortSignal.abort({ kind: 'hook', reason: 'budget' })).kind, 'hook')
  assert.match(describeCancellation(AbortSignal.abort({ kind: 'hook', reason: 'budget' })).text, /budget/)
  assert.equal(describeCancellation(AbortSignal.abort()).kind, 'unknown')
  assert.equal(describeCancellation(undefined).kind, 'unknown')
})

test('a cancelled call keeps the output it had already produced', async () => {
  const { ctx, listeners } = hookCtx()
  attachCancelPolicy(ctx, () => ({ cancelPreserveResult: true, cancelExplainCause: true }))
  const { execute, post: after } = byName(listeners)

  const exec = { name: 'pwsh', agent: { id: 'a' }, signal: AbortSignal.abort({ kind: 'user' }) }
  await execute(exec, async () => REAL_OUTPUT)
  const decision = await post(after, exec, abortedResult())

  assert.equal(decision.kind, 'block')
  const text = decision.feedback.map(block => block.text).join('\n')
  assert.match(text, /reached/)
  assert.match(text, /\[cancelled:/)
  assert.match(text, /the user stopped the turn/)
  assert.equal(decision.info.code, 'ABORTED')
  assert.match(decision.additionalContexts[0].content[0].text, /real result/)
})

test('a cancellation that arrives before the pipeline replaces the success is still preserved', async () => {
  const { ctx, listeners } = hookCtx()
  attachCancelPolicy(ctx, () => ({ cancelPreserveResult: true, cancelExplainCause: true }))
  const { execute, post: after } = byName(listeners)

  const exec = { name: 'pwsh', agent: { id: 'a' }, signal: AbortSignal.abort({ kind: 'parent' }) }
  await execute(exec, async () => REAL_OUTPUT)
  // The pipeline has not replaced this result yet; the caller signal is why it will.
  const decision = await post(after, exec, REAL_OUTPUT)

  assert.equal(decision.kind, 'block')
  assert.match(decision.feedback.at(-1).text, /an owning agent interrupted this session/)
})

test('a call cancelled before its body ran is explained, not restored', async () => {
  const { ctx, listeners } = hookCtx()
  attachCancelPolicy(ctx, () => ({ cancelPreserveResult: true, cancelExplainCause: true }))
  const { post: after } = byName(listeners)

  const exec = { name: 'read', agent: { id: 'a' }, signal: AbortSignal.abort({ kind: 'user' }) }
  const decision = await post(after, exec, abortedResult(ABORTED_BEFORE))

  assert.equal(decision.kind, 'accept')
  const text = decision.additionalContexts[0].content[0].text
  assert.match(text, /before the command started/)
  assert.match(text, /the user stopped the turn/)
})

test('cause naming alone leaves the aborted result in place', async () => {
  const { ctx, listeners } = hookCtx()
  attachCancelPolicy(ctx, () => ({ cancelPreserveResult: false, cancelExplainCause: true }))
  const { execute, post: after } = byName(listeners)

  const exec = { name: 'pwsh', agent: { id: 'a' }, signal: AbortSignal.abort({ kind: 'hook', reason: 'budget' }) }
  await execute(exec, async () => REAL_OUTPUT)
  const decision = await post(after, exec, abortedResult())
  assert.equal(decision.kind, 'accept')
  assert.match(decision.additionalContexts[0].content[0].text, /a plugin hook cancelled it: budget/)
})

test('an unrelated success is left alone', async () => {
  const { ctx, listeners } = hookCtx()
  attachCancelPolicy(ctx, () => ({ cancelPreserveResult: true, cancelExplainCause: true }))
  const { execute, post: after } = byName(listeners)

  const exec = { name: 'pwsh', agent: { id: 'a' }, signal: new AbortController().signal }
  await execute(exec, async () => REAL_OUTPUT)
  const decision = await post(after, exec, REAL_OUTPUT)
  assert.deepEqual(decision, { kind: 'accept' })
})

test('a decision made further down the waterfall is not overridden', async () => {
  const { ctx, listeners } = hookCtx()
  attachCancelPolicy(ctx, () => ({ cancelPreserveResult: true, cancelExplainCause: true }))
  const { post: after } = byName(listeners)

  const exec = { name: 'pwsh', agent: { id: 'a' }, signal: AbortSignal.abort({ kind: 'user' }) }
  const blocked = { kind: 'block', feedback: [{ type: 'text', text: 'other policy blocked this' }] }
  const decision = await after(exec, abortedResult(), async () => blocked)
  assert.equal(decision, blocked)
})

test('both switches off leave a finished call untouched', async () => {
  const { ctx, listeners } = hookCtx()
  attachCancelPolicy(ctx, () => ({ cancelPreserveResult: false, cancelExplainCause: false }))
  const { execute, post: after } = byName(listeners)

  const exec = { name: 'pwsh', agent: { id: 'a' }, signal: AbortSignal.abort({ kind: 'user' }) }
  await execute(exec, async () => REAL_OUTPUT)
  const decision = await post(after, exec, abortedResult())
  assert.deepEqual(decision, { kind: 'accept' })
})
