/**
 * Mitigate the synchronous plugin inventory metadata scan.
 *
 * DSH's Host plugin inventory calls `pluginPackages.metaOf` once for every
 * Loader entry and agent-preset row, synchronously, without caching. Each call
 * resolves and reads locale files and icons. On a full profile this blocks the
 * Host event loop for seconds, so every other request waits behind it.
 *
 * This module keeps DSH's inventory projection intact. It caches `metaOf` by
 * specifier and resolution base, and fills that cache in batches that yield to
 * the event loop. `pluginInventory.list` waits for the cache to settle before
 * calling the original projection, so its own response is delayed but the rest
 * of the Host stays responsive. The cache is dropped when DSH recomposes the
 * profile.
 */

/** Cordis service proxies expose their underlying instance under this key. */
const CORDIS_ORIGINAL = Symbol.for('cordis.original')

/** A timed yield that lets pending I/O and HTTP requests run between reads. */
function yieldToEventLoop() {
  return new Promise(resolve => {
    if (typeof setImmediate === 'function') setImmediate(resolve)
    else setTimeout(resolve, 0)
  })
}

/**
 * Resolve the service instance behind a Cordis traceable proxy.
 * @param service - a service read from the plugin context.
 * @returns the underlying instance when the proxy exposes it.
 */
function rawService(service) {
  if (service === null || typeof service !== 'object') return service
  const original = Reflect.get(service, CORDIS_ORIGINAL)
  return original !== null && typeof original === 'object' ? original : service
}

/**
 * Replace one method on a service instance and remember how to undo it.
 * @param target - the raw service instance.
 * @param name - the method name.
 * @param replacement - the wrapper to install.
 * @returns the undo function, or undefined when the replacement cannot be installed.
 */
function replaceMethod(target, name, replacement) {
  const previousOwn = Object.getOwnPropertyDescriptor(target, name)
  const previous = target[name]
  try {
    target[name] = replacement
  } catch {
    return undefined
  }
  return () => {
    // Another component replaced the method after this wrapper; leave it alone.
    if (target[name] !== replacement) return
    try {
      if (previousOwn === undefined) delete target[name]
      else Object.defineProperty(target, name, previousOwn)
    } catch {
      target[name] = previous
    }
  }
}

/** Cache key for one metadata request. */
function requestKey(specifier, parentURL) {
  return `${specifier}\u0000${parentURL}`
}

/**
 * Install the inventory cache while both DSH services are available.
 * @param ctx - the plugin context that owns the registrations.
 * @param config - reads the current validated config.
 * @returns nothing; the services are optional and absence leaves the plugin quiet.
 */
export function attachInventoryCache(ctx, config) {
  if (typeof ctx?.inject !== 'function') return
  ctx.inject(['pluginInventory', 'pluginPackages'], child => {
    let restoreList
    let restoreMetaOf
    let disposed = false

    const cleanup = () => {
      if (disposed) return
      disposed = true
      if (restoreList !== undefined) restoreList()
      if (restoreMetaOf !== undefined) restoreMetaOf()
    }

    try {
      const inventory = rawService(child.get('pluginInventory'))
      const packages = rawService(child.get('pluginPackages'))
      if (inventory === undefined || packages === undefined) return cleanup()
      if (typeof inventory.list !== 'function' || typeof packages.metaOf !== 'function') return cleanup()

      const originalList = inventory.list
      const originalMetaOf = packages.metaOf
      const runtime = inventory.ctx ?? child
      let cache = new Map()
      let epoch = 0
      let warmEpoch = -1
      let warming
      let wasEnabled

      const invalidate = () => {
        epoch += 1
        cache = new Map()
        warmEpoch = -1
        warming = undefined
      }

      const readMeta = (specifier, parentURL, key) => {
        if (cache.has(key)) return cache.get(key)
        const value = originalMetaOf.call(packages, specifier, parentURL)
        cache.set(key, value)
        return value
      }

      const metaOf = (specifier, parentURL) => {
        if (!enabled()) return originalMetaOf.call(packages, specifier, parentURL)
        return readMeta(specifier, parentURL, requestKey(specifier, parentURL))
      }

      const collectRequests = async () => {
        const requests = []
        const seen = new Set()
        const add = (specifier, parentURL) => {
          if (typeof specifier !== 'string' || typeof parentURL !== 'string') return
          const key = requestKey(specifier, parentURL)
          if (seen.has(key)) return
          seen.add(key)
          requests.push({ key, specifier, parentURL })
        }
        try {
          const loader = child.get('loader') ?? runtime.loader
          if (loader !== undefined && typeof loader.entries === 'function') {
            for (const entry of loader.entries()) {
              if (entry?.options?.group) continue
              const base = entry.parent?.tree?.ctx?.baseUrl
              if (base !== undefined) add(entry.options.name, base)
            }
          }
        } catch {
          // An absent Loader leaves the original inventory to report its own state.
        }
        try {
          const presets = child.get('agentPresets')
          const base = runtime.baseUrl ?? child.baseUrl
          if (presets !== undefined && base !== undefined && typeof presets.compositionInventory === 'function') {
            const compositions = await presets.compositionInventory()
            for (const composition of compositions ?? []) {
              for (const row of composition?.rows ?? []) add(row.moduleName, base)
            }
          }
        } catch {
          // Preset metadata is optional; Loader entries still warm the cache.
        }
        return requests
      }

      const warm = () => {
        if (warmEpoch === epoch) return Promise.resolve()
        if (warming !== undefined) return warming
        const startedAt = epoch
        const pending = (async () => {
          const requests = await collectRequests()
          for (const request of requests) {
            if (disposed || startedAt !== epoch || !enabled()) return
            if (!cache.has(request.key)) {
              try {
                const value = originalMetaOf.call(packages, request.specifier, request.parentURL)
                if (disposed || startedAt !== epoch) return
                cache.set(request.key, value)
              } catch {
                // Leave a failed read uncached so the original inventory can retry it.
              }
              await yieldToEventLoop()
            }
          }
          if (!disposed && startedAt === epoch) warmEpoch = epoch
        })()
        warming = pending
        void pending.then(() => {
          if (warming === pending) warming = undefined
        }, () => {
          if (warming === pending) warming = undefined
        })
        return pending
      }

      const list = async () => {
        if (!enabled()) return originalList.call(inventory)
        for (let attempt = 0; attempt < 2; attempt++) {
          const startedAt = epoch
          try {
            await warm()
          } catch {
            return originalList.call(inventory)
          }
          if (disposed) return originalList.call(inventory)
          if (startedAt === epoch) return originalList.call(inventory)
        }
        return originalList.call(inventory)
      }

      /**
       * Read the current switch and react to a settings edit without a reload.
       * Disabling clears the cache so re-enabling reads fresh metadata.
       */
      function enabled() {
        const next = config().pluginInventoryCache === true
        if (wasEnabled !== undefined && wasEnabled !== next) {
          invalidate()
          if (next) scheduleWarm()
        }
        wasEnabled = next
        return next
      }

      function scheduleWarm() {
        if (disposed) return
        if (typeof setImmediate === 'function') setImmediate(() => { if (!disposed) void warm().catch(() => {}) })
        else setTimeout(() => { if (!disposed) void warm().catch(() => {}) }, 0)
      }

      restoreMetaOf = replaceMethod(packages, 'metaOf', metaOf)
      if (restoreMetaOf === undefined) return cleanup()

      restoreList = replaceMethod(inventory, 'list', list)
      if (restoreList === undefined) return cleanup()

      // Profile recomposition can add, remove, or update packages under an
      // unchanged path, so cached display metadata must not survive it.
      if (typeof child.on === 'function') {
        child.on('app-boot/config-reload', () => {
          invalidate()
          if (enabled()) scheduleWarm()
        })
      }

      if (typeof child.effect === 'function') {
        child.effect(() => cleanup)
      }

      if (enabled()) scheduleWarm()
    } catch (error) {
      cleanup()
      ctx.logger?.warn?.(`antifriction: plugin inventory cache could not start: ${error instanceof Error ? error.message : String(error)}`)
    }
  })
}
