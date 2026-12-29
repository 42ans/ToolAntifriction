import assert from 'node:assert/strict'
import test from 'node:test'

import { apply } from '../index.js'

/**
 * A plugin context whose registrations return disposers, as Cordis effects do.
 * Disposing every returned function models unloading the owning plugin.
 */
function disposableContext() {
  const owned = { sections: [], contexts: [], listeners: [], tools: [], intervals: [] }
  const disposers = []
  const release = (list, value) => {
    const index = list.indexOf(value)
    if (index !== -1) list.splice(index, 1)
  }
  const own = (list, value) => {
    list.push(value)
    const dispose = () => release(list, value)
    disposers.push(dispose)
    return dispose
  }
  const ctx = {
    tools: {
      get() {
        return undefined
      },
      register(definition) {
        return own(owned.tools, definition)
      },
      getAll() {
        return []
      },
    },
    systemPrompt: {
      section(definition) {
        return own(owned.sections, definition)
      },
      context(definition) {
        return own(owned.contexts, definition)
      },
    },
    on(name, listener) {
      return own(owned.listeners, { name, listener })
    },
    get() {
      return undefined
    },
    inject(deps, callback) {
      if (deps.includes('std:timer')) callback(this)
      return Promise.resolve()
    },
    interval(callback, delay) {
      return own(owned.intervals, { callback, delay })
    },
    logger: { warn() {} },
  }
  return { ctx, owned, disposers }
}

const COUNTS = { sections: 3, contexts: 1, listeners: 4, tools: 1, intervals: 1 }

function counts(owned) {
  return Object.fromEntries(Object.entries(owned).map(([name, list]) => [name, list.length]))
}

test('unloading the plugin releases every host registration', () => {
  const first = disposableContext()
  apply(first.ctx, undefined)
  assert.deepEqual(counts(first.owned), COUNTS)

  for (const dispose of first.disposers) dispose()
  assert.deepEqual(counts(first.owned), { sections: 0, contexts: 0, listeners: 0, tools: 0, intervals: 0 })

  const second = disposableContext()
  apply(second.ctx, undefined)
  assert.deepEqual(counts(second.owned), COUNTS)
})
