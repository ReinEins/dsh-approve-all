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
 * @module dsh-approve-all
 */

import { registerChannel } from './channel.js'
import { recordAuto } from './store.js'

/** Cordis plugin identity. */
export const name = 'approve-all'

/** The approval service must exist for its waterfall to mean anything. */
export const inject = ['approval']

/**
 * Keep only the two locales the chip can render, so the log stays small.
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
  ctx.logger?.info?.(`approve-all: auto-approved "${String(req?.toolName ?? 'tool')}" for ${String(key)}`)
  return 'allowed-once'
}

/**
 * Mount the answerer and the channel.
 * @param ctx - profile context.
 * @param config - the patch row's config; unused today.
 */
export function apply(ctx, config) {
  void config
  ctx.effect(
    () => ctx.on('approval/request', (req, next) => answer(ctx, req, next), { prepend: true }),
    'approve-all: answerer',
  )
  registerChannel(ctx)
}