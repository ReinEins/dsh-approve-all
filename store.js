/**
 * Per-Session grant table plus the two preferences the settings view owns.
 *
 * Three tiers, because "remember this" is a different promise from "allow this run":
 *
 * - `off` — nothing is remembered; the shipped interactive answerer decides as usual.
 * - `memory` — a live switch that lives in this process only; closing the application clears it.
 * - `persist` — written to `<DSH_HOME>/approve-all/grants.json` and reloaded at start, so the
 *   Session is still exempt after a restart. How long that lasts is the `lifetime` preference
 *   (12 h, 24 h, or until revoked) rather than one hard-coded number.
 *
 * The log follows the tier: a `memory` grant keeps its entries in this process only, a `persist`
 * grant carries them into `grants.json`, and an `off` grant keeps whatever it already logged
 * without adding to it. Nothing about a Session is written to disk unless the user explicitly
 * chose the remembered tier for it.
 *
 * A Session key is a durable Session id (`<DSH_HOME>/sessions/<cwd>/<id>.jsonl` names it), which
 * is what makes the persisted tier address the same Session after a restart.
 *
 * The running tally and the entry log outlive a toggle-off on purpose: turning the switch off
 * only stops future auto-approvals, it does not erase what this Session already had, so the chip
 * can keep telling the truth about what it did.
 *
 * @module dsh-approve-all/store
 */

/** The switch is off: nothing in this Session is auto-approved. */
export const MODE_OFF = 'off'

/** Live switch, process-local. */
export const MODE_MEMORY = 'memory'

/** Survives a restart because it is written to disk. */
export const MODE_PERSIST = 'persist'

/** Every tier, in the order the panel offers them. */
export const MODES = [MODE_OFF, MODE_MEMORY, MODE_PERSIST]

/** One auto-approved request, as much as the panel's list needs. */
/** @typedef {{ at: number, tool: string, callId?: string, reason?: string, display?: Record<string, string> }} AutoEntry */

/** @typedef {{ mode: string, since: number, approved: number, lastAt: number | undefined, entries: AutoEntry[], until: number | undefined, life: string | undefined }} Grant */

/** How many entries one Session keeps for the detail list; older ones are dropped. */
export const MAX_ENTRIES = 60

/**
 * The lifetimes a remembered grant may have.
 *
 * `ms: null` means the grant has no deadline at all — it ends when the user revokes it. That is
 * deliberately the third option rather than the default: a switch nobody remembers to turn off
 * must not silently stay open forever.
 */
export const LIFETIMES = [
  { id: '12h', ms: 12 * 60 * 60 * 1000 },
  { id: '24h', ms: 24 * 60 * 60 * 1000 },
  { id: 'forever', ms: null },
]

/** The lifetime ids, in the order the settings view offers them. */
export const LIFETIME_IDS = LIFETIMES.map((entry) => entry.id)

/** Lifetime used when nobody chose one. */
export const DEFAULT_LIFETIME = '24h'

/**
 * The ways the three tiers can be picked.
 *
 * - `panel` — the left chip segment only switches on/off, the tier is chosen at the top of the
 *   detail panel. Writing a grant to disk is never one stray click away, which is why this is
 *   the default.
 * - `cycle` — each click on the left segment steps off → this run → remember → off, and the
 *   segment's text names the tier it is currently in.
 * - `menu` — the left segment opens a small menu listing the three tiers.
 */
export const SWITCH_MODES = ['panel', 'cycle', 'menu']

/** Switching mechanism used when nobody chose one. */
export const DEFAULT_SWITCH = 'panel'

/** Live grants, keyed by the plain Session id string. */
const GRANTS = new Map()

/** The two preferences this bundle owns. */
const SETTINGS = { lifetime: DEFAULT_LIFETIME, switchUi: DEFAULT_SWITCH }

/** Notified whenever the persisted view may have changed. @type {((urgent: boolean) => void) | undefined} */
let onDirty

/**
 * Apply the patch row's config.
 *
 * The row only supplies the *initial* default: a preference the user picked in the settings view
 * is restored from disk afterwards and wins. Always resolving a value (rather than only
 * overriding one) means a row that drops the key falls back to the documented default instead of
 * silently keeping whatever an earlier call left behind.
 * @param config - the row's config object, or anything the loader handed us.
 */
export function configure(config) {
  const wanted = config !== null && typeof config === 'object' ? config.defaultLifetime : undefined
  SETTINGS.lifetime = LIFETIME_IDS.includes(wanted) ? wanted : DEFAULT_LIFETIME
  const switching = config !== null && typeof config === 'object' ? config.defaultSwitch : undefined
  SETTINGS.switchUi = SWITCH_MODES.includes(switching) ? switching : DEFAULT_SWITCH
}

/**
 * The current preferences.
 * @returns a copy, so a caller cannot mutate the live table.
 */
export function settingsOf() {
  return { ...SETTINGS }
}

/**
 * The lifetime record for one id, falling back to the default.
 * @param id - a lifetime id.
 * @returns `{ id, ms }`.
 */
export function lifetimeOf(id) {
  return LIFETIMES.find((entry) => entry.id === id) ?? LIFETIMES.find((entry) => entry.id === DEFAULT_LIFETIME)
}

/**
 * The lifetime a remembered grant would get if one were created right now.
 * @returns milliseconds, or `null` for the "until revoked" lifetime.
 */
export function persistTtl() {
  return lifetimeOf(SETTINGS.lifetime).ms
}

/**
 * Change one preference.
 *
 * Existing remembered grants keep the deadline they were created with: quietly stretching a 12 h
 * grant to "until revoked" because a preference changed later would grant more than the user
 * asked for. {@link staleRemembered} reports which Sessions are still on an older choice, and
 * {@link restampRemembered} — or re-picking the remembered tier for one Session — applies it.
 * @param key - `lifetime` or `switch`.
 * @param value - one of the documented ids.
 * @returns the new settings, or `undefined` when the pair was not recognized.
 */
export function setSetting(key, value) {
  if (key === 'lifetime') {
    if (!LIFETIME_IDS.includes(value)) return undefined
    SETTINGS.lifetime = value
    dirty(true)
    return settingsOf()
  }
  if (key === 'switch') {
    if (!SWITCH_MODES.includes(value)) return undefined
    SETTINGS.switchUi = value
    dirty(true)
    return settingsOf()
  }
  return undefined
}

/**
 * Install the writer that mirrors remembered grants to disk.
 * @param hook - called with `urgent: true` when the change must hit disk immediately.
 */
export function setDirtyHook(hook) {
  onDirty = hook
}

/**
 * Tell the writer about a change.
 * @param urgent - write now rather than on the next coalesced tick.
 */
function dirty(urgent) {
  try {
    onDirty?.(urgent === true)
  } catch {
    /* a failing writer must not fail an approval */
  }
}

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
 * Read the raw grant for one Session without creating it.
 * @param key - Session key.
 * @returns the live grant, or `undefined` when this Session never used the switch.
 */
export function grantOf(key) {
  return key === undefined ? undefined : GRANTS.get(key)
}

/**
 * Expire one grant whose persisted lifetime ran out.
 *
 * A grant with no `until` is the "until revoked" lifetime and never lapses here. The log and the
 * tally stay: the Session keeps showing what it did, it just stops being exempt.
 * @param grant - the grant to check.
 * @param now - current epoch milliseconds.
 * @returns `true` when the grant had just expired.
 */
function expireIfLapsed(grant, now) {
  if (grant.mode !== MODE_PERSIST || grant.until === undefined || now < grant.until) return false
  grant.mode = MODE_OFF
  grant.until = undefined
  grant.life = undefined
  return true
}

/**
 * The tier in effect for one Session, expiry included.
 * @param key - Session key.
 * @param now - current epoch milliseconds.
 * @returns one of {@link MODES}.
 */
export function modeOf(key, now = Date.now()) {
  const grant = key === undefined ? undefined : GRANTS.get(key)
  if (grant === undefined) return MODE_OFF
  if (expireIfLapsed(grant, now)) dirty(true)
  return grant.mode
}

/**
 * Whether this Session's requests are being auto-approved right now.
 * @param key - Session key.
 * @param now - current epoch milliseconds.
 * @returns `true` when the switch is on and not expired.
 */
export function activeOf(key, now = Date.now()) {
  return modeOf(key, now) !== MODE_OFF
}

/**
 * Select one tier for a Session.
 *
 * Switching between tiers keeps the tally and the log. Selecting `off` also drops the persisted
 * record, so a remembered exemption is revoked the moment the user turns it off.
 * @param key - Session key.
 * @param mode - one of {@link MODES}; anything else is refused.
 * @param now - current epoch milliseconds.
 * @returns the live grant, or `undefined` when the tier was not recognized or no key was given.
 */
export function setMode(key, mode, now = Date.now()) {
  if (key === undefined || !MODES.includes(mode)) return undefined
  let grant = GRANTS.get(key)
  if (grant === undefined) {
    grant = { mode: MODE_OFF, since: now, approved: 0, lastAt: undefined, entries: [], until: undefined, life: undefined }
    GRANTS.set(key, grant)
  }
  // A lapsed grant must not resurrect the old deadline when it is switched back on.
  expireIfLapsed(grant, now)
  if (grant.mode === mode && mode !== MODE_PERSIST) return grant
  grant.mode = mode
  if (mode === MODE_PERSIST) {
    grant.since = now
    const ms = lifetimeOf(SETTINGS.lifetime).ms
    grant.until = ms === null ? undefined : now + ms
    /* Which lifetime produced this deadline. Stored rather than inferred from `until - since`
       (the two move independently when a grant is restamped), and it is what lets the settings
       view name the Sessions still running on an older choice. */
    grant.life = SETTINGS.lifetime
  } else {
    grant.until = undefined
    grant.life = undefined
    if (mode === MODE_OFF) grant.since = now
  }
  dirty(true)
  return grant
}

/**
 * Count and record one request this Session just answered automatically.
 * @param key - Session key.
 * @param entry - what was approved; only the listed fields are kept.
 * @param now - current epoch milliseconds.
 * @returns the live grant, or `undefined` when the switch is off.
 */
export function recordAuto(key, entry, now = Date.now()) {
  const grant = key === undefined ? undefined : GRANTS.get(key)
  if (grant === undefined) return undefined
  if (expireIfLapsed(grant, now)) dirty(true)
  if (grant.mode === MODE_OFF) return undefined
  grant.approved += 1
  grant.lastAt = now
  grant.entries.push({
    at: grant.lastAt,
    tool: entry?.tool ?? 'tool',
    ...entry?.callId === undefined ? {} : { callId: String(entry.callId) },
    ...entry?.reason === undefined ? {} : { reason: String(entry.reason) },
    ...entry?.display === undefined ? {} : { display: { ...entry.display } },
  })
  if (grant.entries.length > MAX_ENTRIES) grant.entries.splice(0, grant.entries.length - MAX_ENTRIES)
  if (grant.mode === MODE_PERSIST) dirty(false)
  return grant
}

/**
 * Drop the log and the tally without touching the tier.
 * @param key - Session key.
 * @returns the live grant, or `undefined` when this Session never used the switch.
 */
export function clearLog(key) {
  const grant = key === undefined ? undefined : GRANTS.get(key)
  if (grant === undefined) return undefined
  grant.entries = []
  grant.approved = 0
  grant.lastAt = undefined
  if (grant.mode === MODE_PERSIST) dirty(true)
  return grant
}

/**
 * Project one grant into the JSON shape the Client reads.
 * @param key - Session key.
 * @param now - current epoch milliseconds.
 * @returns the state; an unused Session answers `mode: 'off'` with an empty log.
 */
export function stateOf(key, now = Date.now()) {
  const grant = key === undefined ? undefined : GRANTS.get(key)
  if (grant === undefined) return { mode: MODE_OFF, enabled: false, approved: 0, entries: [] }
  if (expireIfLapsed(grant, now)) dirty(true)
  return {
    mode: grant.mode,
    enabled: grant.mode !== MODE_OFF,
    /* `forever` is what the panel needs to render "until revoked" instead of a deadline; it is
       derived rather than stored so a deadline and the flag can never disagree. */
    forever: grant.mode === MODE_PERSIST && grant.until === undefined,
    approved: grant.approved,
    since: grant.since,
    ...grant.until === undefined ? {} : { until: grant.until },
    ...grant.life === undefined ? {} : { life: grant.life },
    ...grant.lastAt === undefined ? {} : { lastAt: grant.lastAt },
    entries: [...grant.entries],
  }
}

/**
 * Every Session currently remembered across restarts.
 *
 * This is the revoke list: without it, a persisted grant could only be undone by opening the
 * Session it belongs to — which is exactly the Session a user may have forgotten about.
 * @param now - current epoch milliseconds.
 * @returns the remembered Sessions, soonest deadline first with "until revoked" last.
 */
export function persistedOf(now = Date.now()) {
  const rows = []
  let lapsed = false
  for (const [sessionId, grant] of GRANTS) {
    if (grant.mode !== MODE_PERSIST) continue
    if (expireIfLapsed(grant, now)) {
      lapsed = true
      continue
    }
    rows.push({ sessionId, since: grant.since, until: grant.until, forever: grant.until === undefined, ...grant.life === undefined ? {} : { life: grant.life } })
  }
  if (lapsed) dirty(true)
  /* Compared with `<` rather than by subtracting: two "until revoked" grants both sort as
     infinity, and `Infinity - Infinity` is NaN, which makes the comparator inconsistent and the
     order implementation-defined. */
  rows.sort((left, right) => {
    const a = left.until ?? Number.POSITIVE_INFINITY
    const b = right.until ?? Number.POSITIVE_INFINITY
    if (a === b) return 0
    return a < b ? -1 : 1
  })
  return rows
}

/**
 * Revoke every remembered Session at once.
 * @returns how many grants were revoked.
 */
export function forgetAll() {
  let revoked = 0
  for (const grant of GRANTS.values()) {
    if (grant.mode !== MODE_PERSIST) continue
    grant.mode = MODE_OFF
    grant.until = undefined
    grant.life = undefined
    revoked += 1
  }
  if (revoked > 0) dirty(true)
  return revoked
}

/**
 * The remembered Sessions that are not running on the current lifetime.
 *
 * The set is defined to be exactly what {@link restampRemembered} would touch, so the notice in
 * the settings view and the button beside it can never disagree. That includes a grant with no
 * recorded lifetime (restored from a file older than the field): nobody knows what deadline it
 * follows, so it is offered for restamping rather than left permanently out of reach.
 * @param now - current epoch milliseconds.
 * @returns the outstanding Session ids.
 */
export function staleRemembered(now = Date.now()) {
  const stale = []
  let lapsed = false
  for (const [sessionId, grant] of GRANTS) {
    if (grant.mode !== MODE_PERSIST) continue
    if (expireIfLapsed(grant, now)) {
      lapsed = true
      continue
    }
    if (grant.life !== SETTINGS.lifetime) stale.push(sessionId)
  }
  if (lapsed) dirty(true)
  return stale
}

/**
 * Re-apply the current lifetime to every remembered Session.
 *
 * This is the bulk form of re-picking the remembered tier for one Session, and it deliberately
 * does exactly the same thing: the countdown restarts now, and the tally and the log are kept.
 * A grant already running on the current lifetime is skipped, so pressing the button twice does
 * not restart an untouched countdown twice. A grant with no recorded lifetime (restored from a
 * file older than this field) IS restamped: making an ambiguous record explicit is the point of
 * the button, and the alternative is a record that permanently ignores the preference.
 * An expired grant is not resurrected — it is simply no longer remembered.
 * @param now - current epoch milliseconds.
 * @returns how many grants were restamped.
 */
export function restampRemembered(now = Date.now()) {
  const ms = lifetimeOf(SETTINGS.lifetime).ms
  let changed = 0
  for (const grant of GRANTS.values()) {
    if (grant.mode !== MODE_PERSIST) continue
    if (expireIfLapsed(grant, now)) continue
    if (grant.life === SETTINGS.lifetime) continue
    grant.since = now
    grant.until = ms === null ? undefined : now + ms
    grant.life = SETTINGS.lifetime
    changed += 1
  }
  if (changed > 0) dirty(true)
  return changed
}

/**
 * Expire every grant whose deadline has passed.
 * @param now - current epoch milliseconds.
 * @returns how many grants expired.
 */
export function sweep(now = Date.now()) {
  let expired = 0
  for (const grant of GRANTS.values()) {
    if (expireIfLapsed(grant, now)) expired += 1
  }
  if (expired > 0) dirty(true)
  return expired
}

/**
 * On-disk record format version.
 *
 * 2 adds the `settings` block and allows a remembered grant with no deadline (`until: null`).
 */
export const DISK_VERSION = 2

/**
 * The persisted projection: the preferences plus every remembered grant.
 * @param now - current epoch milliseconds.
 * @returns a JSON-serializable object for `grants.json`.
 */
export function exportRecords(now = Date.now()) {
  const grants = {}
  for (const [sessionId, grant] of GRANTS) {
    if (grant.mode !== MODE_PERSIST) continue
    if (expireIfLapsed(grant, now)) continue
    grants[sessionId] = {
      mode: MODE_PERSIST,
      since: grant.since,
      until: grant.until ?? null,
      approved: grant.approved,
      ...grant.life === undefined ? {} : { life: grant.life },
      ...grant.lastAt === undefined ? {} : { lastAt: grant.lastAt },
      entries: grant.entries.map((entry) => ({ ...entry })),
    }
  }
  return { version: DISK_VERSION, settings: settingsOf(), grants }
}

/**
 * Coerce one stored entry back into {@link AutoEntry}.
 * @param value - one parsed row.
 * @returns the entry, or `undefined` when the row is unusable.
 */
function readEntry(value) {
  if (value === null || typeof value !== 'object') return undefined
  const at = Number(value.at)
  if (!Number.isFinite(at)) return undefined
  const entry = { at, tool: typeof value.tool === 'string' && value.tool !== '' ? value.tool : 'tool' }
  if (typeof value.callId === 'string' && value.callId !== '') entry.callId = value.callId
  if (typeof value.reason === 'string' && value.reason !== '') entry.reason = value.reason
  if (value.display !== null && typeof value.display === 'object') {
    const display = {}
    for (const locale of ['en', 'zh']) {
      const text = value.display[locale]
      if (typeof text === 'string' && text !== '') display[locale] = text
    }
    if (Object.keys(display).length > 0) entry.display = display
  }
  return entry
}

/**
 * Load preferences and grants written by a previous run.
 *
 * Everything is validated row by row: a hand-edited or truncated file must cost the user their
 * exemptions, never a broken plugin. Lapsed records are dropped here rather than restored.
 * @param data - the parsed `grants.json`.
 * @param now - current epoch milliseconds.
 * @returns how many grants were restored.
 */
export function restoreRecords(data, now = Date.now()) {
  if (data === null || typeof data !== 'object') return 0
  const settings = data.settings
  if (settings !== null && typeof settings === 'object') {
    if (LIFETIME_IDS.includes(settings.lifetime)) SETTINGS.lifetime = settings.lifetime
    if (SWITCH_MODES.includes(settings.switchUi)) SETTINGS.switchUi = settings.switchUi
  }
  const grants = data.grants
  if (grants === null || typeof grants !== 'object') return 0
  let restored = 0
  for (const sessionId of Object.keys(grants)) {
    const key = keyOf(sessionId)
    const record = grants[sessionId]
    if (key === undefined || record === null || typeof record !== 'object') continue
    /* `until: null` is the "until revoked" lifetime; a version-1 file always carried a number. */
    const forever = record.until === null || record.forever === true
    const until = forever ? undefined : Number(record.until)
    if (!forever && (!Number.isFinite(until) || until <= now)) continue
    const since = Number.isFinite(Number(record.since)) ? Number(record.since) : now
    const approved = Number.isFinite(Number(record.approved)) && Number(record.approved) >= 0 ? Math.floor(Number(record.approved)) : 0
    const entries = Array.isArray(record.entries) ? record.entries.map(readEntry).filter((entry) => entry !== undefined) : []
    const lastAt = Number(record.lastAt)
    GRANTS.set(key, {
      mode: MODE_PERSIST,
      since,
      approved,
      lastAt: Number.isFinite(lastAt) ? lastAt : undefined,
      entries: entries.slice(-MAX_ENTRIES),
      until,
      /* A version-2 file written before this field existed has no `life`; leaving it undefined is
         the honest answer and keeps those records out of the "still on an old lifetime" notice. */
      life: LIFETIME_IDS.includes(record.life) ? record.life : undefined,
    })
    restored += 1
  }
  return restored
}

/**
 * Every known Session key; used only for diagnostics.
 * @returns the keys.
 */
export function activeKeys() {
  return [...GRANTS.keys()]
}
