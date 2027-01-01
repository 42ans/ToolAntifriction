import assert from 'node:assert/strict'
import test from 'node:test'

import { attachInventoryCache } from '../lib/inventory.js'

const CORDIS_ORIGINAL = Symbol.for('cordis.original')
const BASE = 'file:///profile/'

function proxyOf(raw) {
  return { [CORDIS_ORIGINAL]: raw }
}

function entry(name, options = {}) {
  return {
    options: { name, group: options.group === true },
    parent: { tree: { ctx: { baseUrl: options.base ?? BASE } } },
  }
}

/**
 * A small stand-in for the Host services the cache wraps. The inventory's list
 * method mirrors DSH's projection: it reads every entry and preset row through
 * pluginPackages.metaOf.
 */
function harness(options = {}) {
  let metaCalls = 0
  let listCalls = 0
  let presetCalls = 0
  const state = { pluginInventoryCache: options.enabled ?? true }
  const entries = options.entries ?? [entry('entry-a'), entry('entry-b'), entry('entry-c')]
  const presets = options.presets === false ? undefined : {
    async compositionInventory() {
      presetCalls += 1
      return [{ id: 'default', rows: [{ moduleName: 'preset-a' }, { moduleName: 'entry-a' }] }]
    },
  }

  class Packages {
    metaOf(specifier, parentURL) {
      metaCalls += 1
      return { title: { en: `${specifier} @ ${parentURL}` } }
    }
  }

  class Inventory {
    constructor() {
      this.ctx = { baseUrl: BASE }
    }

    async list() {
      listCalls += 1
      const entriesOut = []
      for (const item of entries) {
        if (item.options.group) continue
        const base = item.parent.tree.ctx.baseUrl
        const meta = base === undefined ? undefined : packages.metaOf(item.options.name, base)
        entriesOut.push({ moduleName: item.options.name, ...(meta === undefined ? {} : { meta }) })
      }
      if (presets === undefined) return { entries: entriesOut }
      const rowsOut = []
      for (const composition of await presets.compositionInventory()) {
        for (const row of composition.rows) {
          const meta = this.ctx.baseUrl === undefined ? undefined : packages.metaOf(row.moduleName, this.ctx.baseUrl)
          rowsOut.push({ moduleName: row.moduleName, ...(meta === undefined ? {} : { meta }) })
        }
      }
      return { entries: entriesOut, rows: rowsOut }
    }
  }

  const inventory = new Inventory()
  const packages = new Packages()
  const listeners = new Map()
  const cleanups = []

  const child = {
    baseUrl: BASE,
    get(name) {
      if (name === 'pluginInventory') return proxyOf(inventory)
      if (name === 'pluginPackages') return proxyOf(packages)
      if (name === 'loader') return { entries: () => entries }
      if (name === 'agentPresets') return presets
      return undefined
    },
    on(event, listener) {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return () => {
        const index = list.indexOf(listener)
        if (index !== -1) list.splice(index, 1)
      }
    },
    effect(callback) {
      const dispose = callback()
      if (typeof dispose === 'function') cleanups.push(dispose)
      return dispose
    },
  }

  const ctx = {
    get: child.get,
    logger: { warn() {} },
    inject(deps, callback) {
      assert.deepEqual(deps, ['pluginInventory', 'pluginPackages'])
      callback(child)
      return Promise.resolve()
    },
  }

  attachInventoryCache(ctx, () => ({ ...state }))

  return {
    ctx,
    child,
    inventory,
    packages,
    state,
    counts: () => ({ metaCalls, listCalls, presetCalls }),
    emit(event) {
      for (const listener of listeners.get(event) ?? []) listener()
    },
    dispose() {
      for (const cleanup of cleanups.splice(0).reverse()) cleanup()
    },
  }
}

test('concurrent inventory reads share one metadata scan and then reuse the cache', async () => {
  const fake = harness()
  const first = fake.inventory.list()
  const second = fake.inventory.list()
  const [a, b] = await Promise.all([first, second])
  assert.equal(a.entries.length, 3)
  assert.equal(a.rows.length, 2)
  assert.equal(a.entries[0].meta.title.en, 'entry-a @ file:///profile/')
  assert.deepEqual(b, a)
  assert.equal(fake.counts().metaCalls, 4)
  assert.equal(fake.counts().listCalls, 2)

  await fake.inventory.list()
  assert.equal(fake.counts().metaCalls, 4)
  assert.equal(fake.counts().listCalls, 3)
  fake.dispose()
})

test('the first list read yields to the event loop between metadata reads', async () => {
  const entries = Array.from({ length: 6 }, (_, index) => entry(`entry-${String(index)}`))
  const fake = harness({ entries, presets: false })
  let externalRan = false
  let callsWhenExternalRan = -1
  setImmediate(() => {
    externalRan = true
    callsWhenExternalRan = fake.counts().metaCalls
  })
  await fake.inventory.list()
  assert.equal(externalRan, true)
  assert.ok(callsWhenExternalRan >= 1)
  assert.ok(callsWhenExternalRan < entries.length)
  assert.equal(fake.counts().metaCalls, entries.length)
  fake.dispose()
})

test('the switch off bypasses the cache on every read', async () => {
  const fake = harness({ enabled: false })
  await fake.inventory.list()
  await fake.inventory.list()
  assert.deepEqual(fake.counts(), { metaCalls: 10, listCalls: 2, presetCalls: 2 })
  fake.dispose()
})

test('a settings change clears the cache on both transitions', async () => {
  const fake = harness()
  await fake.inventory.list()
  assert.equal(fake.counts().metaCalls, 4)

  fake.state.pluginInventoryCache = false
  await fake.inventory.list()
  assert.equal(fake.counts().metaCalls, 9)

  fake.state.pluginInventoryCache = true
  await fake.inventory.list()
  assert.equal(fake.counts().metaCalls, 13)
  fake.dispose()
})

test('profile recomposition drops cached metadata', async () => {
  const fake = harness()
  await fake.inventory.list()
  assert.equal(fake.counts().metaCalls, 4)
  fake.emit('app-boot/config-reload')
  await fake.inventory.list()
  assert.equal(fake.counts().metaCalls, 8)
  fake.dispose()
})

test('profile recomposition warms the cache again without waiting for a read', async () => {
  const fake = harness()
  await fake.inventory.list()
  assert.equal(fake.counts().metaCalls, 4)
  fake.emit('app-boot/config-reload')
  for (let tick = 0; tick < 30 && fake.counts().metaCalls < 8; tick++) {
    await new Promise(resolve => setImmediate(resolve))
  }
  assert.equal(fake.counts().metaCalls, 8)
  fake.dispose()
})

test('unloading restores the original prototype methods and stops caching', async () => {
  const fake = harness()
  await fake.inventory.list()
  assert.equal(Object.hasOwn(fake.packages, 'metaOf'), true)
  assert.equal(Object.hasOwn(fake.inventory, 'list'), true)

  fake.dispose()
  assert.equal(Object.hasOwn(fake.packages, 'metaOf'), false)
  assert.equal(Object.hasOwn(fake.inventory, 'list'), false)

  const before = fake.counts()
  await fake.inventory.list()
  assert.equal(fake.counts().metaCalls, before.metaCalls + 5)
  assert.equal(fake.counts().listCalls, before.listCalls + 1)
})

test('missing services leave the inventory untouched', () => {
  let injected = false
  const ctx = {
    logger: { warn() {} },
    inject(deps, callback) {
      injected = true
      assert.deepEqual(deps, ['pluginInventory', 'pluginPackages'])
      callback({
        get() {
          return undefined
        },
        effect() {},
      })
      return Promise.resolve()
    },
  }
  assert.doesNotThrow(() => attachInventoryCache(ctx, () => ({ pluginInventoryCache: true })))
  assert.equal(injected, true)
})
