/**
 * Per-Session grant table for the approve-all bundle.
 *
 * Deliberately process-local: "本会话全部同意" is a live-session convenience, so closing the
 * application returns every Session to the normal interactive answerer. Nothing is written to
 * the Session log, and no consent survives a restart.
 *
 * The running tally and the entry log outlive a toggle-off on purpose: turning the switch off
 * only stops future auto-approvals, it does not erase what this Session already had, so the chip
 * can keep telling the truth about what it did.
 *
 * @module dsh-approve-all/store
 */

/** One auto-approved request, as much as the chip's detail list needs. */
/** @typedef {{ at: number, tool: string, callId?: string, reason?: string, display?: Record<string, string> }} AutoEntry */

/** @typedef {{ enabled: boolean, since: number, approved: number, lastAt: number | undefined, entries: AutoEntry[] }} Grant */

/** How many entries one Session keeps for the detail list; older ones are dropped. */
export const MAX_ENTRIES = 60

/** Live grants, keyed by the plain Session id string. */
const GRANTS = new Map()

/**
 * Normalize one Session identity to the map key.
 * @param value - a Session id, or anything an event hands us.
 * @returns the key, or `undefined` when the value cannot name a Session.
 */
export function keyOf(value) {
  if (typeof value === 'string') return value === '' ? undefined : value
  if (value === null || value === undefined) return undefined
  const text = String(value)
  return text === '' ? undefined : text
}

/**
 * Read the grant for one Session without creating it.
 * @param key - Session key.
 * @returns the live grant, or `undefined` when this Session never used the switch.
 */
export function grantOf(key) {
  return key === undefined ? undefined : GRANTS.get(key)
}

/**
 * Turn the switch on, keeping an existing tally and log.
 * @param key - Session key.
 * @returns the live grant.
 */
export function enable(key) {
  const existing = GRANTS.get(key)
  if (existing !== undefined) {
    existing.enabled = true
    return existing
  }
  const created = { enabled: true, since: Date.now(), approved: 0, lastAt: undefined, entries: [] }
  GRANTS.set(key, created)
  return created
}

/**
 * Turn the switch off; the tally and the log stay for the chip.
 * @param key - Session key.
 * @returns `true` when a grant was switched off.
 */
export function disable(key) {
  const grant = GRANTS.get(key)
  if (grant === undefined || grant.enabled !== true) return false
  grant.enabled = false
  return true
}

/**
 * Count and record one request this Session just answered automatically.
 * @param key - Session key.
 * @param entry - what was approved; only the listed fields are kept.
 * @returns the live grant, or `undefined` when the switch is off.
 */
export function recordAuto(key, entry) {
  const grant = GRANTS.get(key)
  if (grant === undefined || grant.enabled !== true) return undefined
  grant.approved += 1
  grant.lastAt = Date.now()
  grant.entries.push({
    at: grant.lastAt,
    tool: entry?.tool ?? 'tool',
    ...entry?.callId === undefined ? {} : { callId: String(entry.callId) },
    ...entry?.reason === undefined ? {} : { reason: String(entry.reason) },
    ...entry?.display === undefined ? {} : { display: { ...entry.display } },
  })
  if (grant.entries.length > MAX_ENTRIES) grant.entries.splice(0, grant.entries.length - MAX_ENTRIES)
  return grant
}

/**
 * Drop the log and the tally without touching the switch itself.
 * @param key - Session key.
 * @returns the live grant, or `undefined` when this Session never used the switch.
 */
export function clearLog(key) {
  const grant = GRANTS.get(key)
  if (grant === undefined) return undefined
  grant.entries = []
  grant.approved = 0
  grant.lastAt = undefined
  return grant
}

/**
 * Project one grant into the JSON shape the Client reads.
 * @param key - Session key.
 * @returns the state, with `enabled: false, approved: 0` when this Session never used the switch.
 */
export function stateOf(key) {
  const grant = key === undefined ? undefined : GRANTS.get(key)
  if (grant === undefined) return { enabled: false, approved: 0, entries: [] }
  return {
    enabled: grant.enabled === true,
    approved: grant.approved,
    since: grant.since,
    ...grant.lastAt === undefined ? {} : { lastAt: grant.lastAt },
    entries: [...grant.entries],
  }
}

/**
 * Every known Session key; used only for diagnostics.
 * @returns the keys.
 */
export function activeKeys() {
  return [...GRANTS.keys()]
}