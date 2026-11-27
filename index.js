/**
 * Host half of the approve-all bundle.
 *
 * One `approval/request` answerer (hydration, `prepend: true`) claims every approval request
 * belonging to a Session whose switch is on and answers `allowed-once` — the only grant the
 * approval protocol has. Everything else falls through to `next()`, so the shipped interactive
 * answerer keeps behaving exactly as before for every other Session.
 *
 * Order matters: `@deepseek-ai/dsh-user-approval` decides its `never` policy BEFORE dispatching
 * the waterfall, so a Session pinned to `never` (every in-process delegated child, and any
 * session the user set to reject) can never be rescued here. Only `ask` sessions reach us.
 *
 * The switch itself is written through the bundle's own same-origin channel (see `channel.js`)
 * because a Session command would append `command/run` + `command/done` to the chat.
 *
 * Persistence is deliberately narrow: only the `persist` tier is written, only when it changes,
 * and every record carries its own deadline (or none, for the "until revoked" lifetime). Turning
 * the switch off drops the record, so "remembered" and "open" cannot drift apart. The log follows
 * the tier: a `memory` grant never reaches the disk, a `persist` grant carries its log with it.
 *
 * @module dsh-approve-all
 */

import { registerChannel } from './channel.js'
import { loadRecords, saveRecords } from './disk.js'
import {
  configure,
  exportRecords,
  recordAuto,
  restoreRecords,
  setDirtyHook,
  sweep,
} from './store.js'

/** Cordis plugin identity. */
export const name = 'approve-all'

/** The approval service must exist for its waterfall to mean anything. */
export const inject = ['approval']

/** How often a lapsed persisted grant is noticed while the process is otherwise idle. */
const SWEEP_MS = 60_000

/** How long a burst of auto-approvals is coalesced before the store is written once. */
const WRITE_DELAY_MS = 1000

/**
 * Keep only the two locales the panel can render, so the log stays small.
 * @param display - the request's `displayReason` map.
 * @returns a trimmed copy, or `undefined` when there is nothing to show.
 */
function pickDisplay(display) {
  if (display === null || typeof display !== 'object') return undefined
  const picked = {}
  for (const locale of ['en', 'zh']) {
    const text = display[locale]
    if (typeof text === 'string' && text !== '') picked[locale] = text
  }
  return Object.keys(picked).length === 0 ? undefined : picked
}

/**
 * Answer one approval request.
 *
 * Returning a string claims the request; calling `next()` delegates to the later answerers.
 * @param ctx - Host plugin context.
 * @param req - the pending request (`ApprovalRequestEvent`).
 * @param next - the downstream answerer chain.
 * @returns the closed outcome.
 */
function answer(ctx, req, next) {
  const key = req?.agent?.id
  if (key === undefined) return next()
  const grant = recordAuto(String(key), {
    tool: req?.toolName,
    callId: req?.callId,
    reason: req?.reason,
    display: pickDisplay(req?.displayReason),
  })
  if (grant === undefined) return next()
  ctx.logger?.info?.(`approve-all: auto-approved "${String(req?.toolName ?? 'tool')}" for ${String(key)} (${grant.mode})`)
  return 'allowed-once'
}

/**
 * Build the store writer used by this plugin instance.
 *
 * Writes are serialized and coalesced: a burst of approvals in a persisted Session reaches the
 * disk once per {@link WRITE_DELAY_MS}, while a tier change writes immediately (the user is
 * looking at that answer). A failed write is logged and retried by the next change; it never
 * fails an approval or blocks one.
 * @param ctx - Host plugin context.
 * @returns `{ touch, stop }` — the dirty hook and its teardown.
 */
function makeWriter(ctx) {
  let pending
  let urgent = false
  let writing
  let stopped = false

  async function flush() {
    if (stopped || writing !== undefined) return
    writing = (async () => {
      try {
        await saveRecords(exportRecords())
      } catch (error) {
        ctx.logger?.warn?.(`approve-all: could not save the remembered switches: ${error?.message ?? error}`)
      } finally {
        writing = undefined
      }
    })()
    await writing
  }

  function touch(now) {
    if (stopped) return
    if (now === true) {
      urgent = true
      if (pending !== undefined) {
        clearTimeout(pending)
        pending = undefined
      }
      void flush()
      return
    }
    if (urgent || pending !== undefined) return
    pending = setTimeout(() => {
      pending = undefined
      void flush()
    }, WRITE_DELAY_MS)
    /* A timer must never hold the process open on shutdown. */
    pending?.unref?.()
  }

  function stop() {
    stopped = true
    urgent = false
    if (pending !== undefined) clearTimeout(pending)
    pending = undefined
  }

  return { touch, stop }
}

/**
 * Mount the answerer, the store and the channel.
 * @param ctx - profile context.
 * @param config - the patch row's config (`defaultLifetime`, `defaultSwitch`); a value the user
 *   picked in the settings view is restored from disk afterwards and wins over both.
 */
export function apply(ctx, config) {
  configure(config)

  const writer = makeWriter(ctx)
  setDirtyHook(writer.touch)
  ctx.effect(() => () => {
    setDirtyHook(undefined)
    writer.stop()
  }, 'approve-all: writer teardown')

  ctx.effect(
    () => ctx.on('approval/request', (req, next) => answer(ctx, req, next), { prepend: true }),
    'approve-all: answerer',
  )

  /* Restore before the first request can arrive, so a remembered Session is exempt from the very
     first turn after a restart rather than only after the panel is opened. */
  ctx.effect(() => {
    let cancelled = false
    void (async () => {
      try {
        const records = await loadRecords((message) => ctx.logger?.warn?.(`approve-all: ${message}`))
        if (cancelled) return
        const restored = restoreRecords(records)
        if (restored > 0) ctx.logger?.info?.(`approve-all: restored ${restored} remembered Session(s)`)
      } catch (error) {
        ctx.logger?.warn?.(`approve-all: could not restore remembered switches: ${error?.message ?? error}`)
      }
    })()
    return () => {
      cancelled = true
    }
  }, 'approve-all: restore')

  /* A deadline passes whether or not anything happens, so expiry cannot depend on a request
     arriving. The sweep only reports; every read already checks the deadline. */
  ctx.effect(() => {
    const timer = setInterval(() => sweep(), SWEEP_MS)
    timer.unref?.()
    return () => clearInterval(timer)
  }, 'approve-all: expiry sweep')

  registerChannel(ctx)
}
