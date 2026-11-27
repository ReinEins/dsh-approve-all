/**
 * Silent Host ↔ Client channel for the approve-all switch.
 *
 * A Session command is the wrong transport: `remote.commands.execute` appends `command/run` +
 * `command/done` to the Session log and the chat renders both, so the chip would litter the
 * conversation every time it polled or toggled. One exact Fetch route on Connection's shared
 * `/api` channel answers the page directly and records nothing.
 *
 * Connection owns the security: an `/api` request is admitted only after its Host/Origin fence
 * and browser authentication pass, `createSharedFetchHandler` then dispatches to this route with
 * the admitted Peer. Registering through `connection.fetch` is what makes POST available at all.
 *
 * @module dsh-approve-all/channel
 */

import {
  activeOf,
  clearLog,
  DEFAULT_LIFETIME,
  DEFAULT_SWITCH,
  forgetAll,
  keyOf,
  LIFETIMES,
  modeOf,
  MODES,
  persistTtl,
  persistedOf,
  restampRemembered,
  setMode,
  setSetting,
  settingsOf,
  staleRemembered,
  stateOf,
  SWITCH_MODES,
} from './store.js'

/** Absolute path on the shared `/api` channel; the Client half uses the same literal. */
export const CHANNEL_PATH = '/api/approve-all'

/**
 * Answer shape this module speaks.
 *
 * The Client half and the Host half are reloaded by different mechanisms: the browser takes a
 * page refresh, while a linked Host package only reloads on a profile recomposition. Without a
 * version on every answer, a stale Host that predates a field would look like a working one that
 * simply had nothing to report. Bump this whenever the answer gains a field the Client needs.
 *
 * 3 — `mode` (off / memory / persist) replaces the bare `enabled` flag, and `persisted` lists the
 *     Sessions remembered across restarts. `enabled` stays for older pages.
 * 4 — `settings` carries the two preferences (remembered lifetime, how the tiers are picked) and
 *     `lifetimes` / `switchModes` describe the choices, so the settings view renders whatever the
 *     Host actually supports instead of a hard-coded list.
 * 5 — every remembered row and the Session snapshot carry `life` (the lifetime the grant was
 *     created with), and `staleRemembered` names the Sessions still on an older choice, so the
 *     settings view can offer to update them instead of leaving the user to find each one.
 */
export const PROTOCOL = 5

/** Actions the channel accepts. */
const ACTIONS = new Set(['state', 'set', 'clear', 'forget', 'settings', 'restamp'])

/**
 * Build one JSON response.
 * @param status - HTTP status code.
 * @param payload - JSON-serializable body.
 * @returns the response.
 */
function json(status, payload) {
  return new Response(JSON.stringify({ protocol: PROTOCOL, ...payload }), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

/**
 * Refuse a request whose `Origin` names another site.
 *
 * Connection's fence already covers this; the check is repeated here so the route is not
 * silently cross-site reachable. The comparison uses the `host` header, never the request URL:
 * the carrier bridges a node request into a Fetch `Request` whose URL carries a placeholder
 * origin, so a URL-based comparison would reject the page's own same-origin POST.
 * @param request - the incoming request.
 * @returns 403, or `undefined` when the origin matches (or is absent, as a same-origin GET has).
 */
function crossOriginOf(request) {
  const origin = request.headers.get('origin')
  if (origin === null || origin === 'null') return undefined
  const host = request.headers.get('host')
  if (host === null) return 403
  try {
    return new URL(origin).host === host ? undefined : 403
  } catch {
    return 403
  }
}

/**
 * The vocabulary the settings view renders.
 *
 * Sent with every answer rather than baked into the page, so adding a lifetime is a Host-only
 * change and an older page degrades to whatever it already knew.
 * @returns the choices.
 */
function vocabulary() {
  return {
    lifetimes: LIFETIMES,
    defaultLifetime: DEFAULT_LIFETIME,
    switchModes: SWITCH_MODES,
    defaultSwitch: DEFAULT_SWITCH,
  }
}

/**
 * The full answer for one Session: its own grant plus the remember list the panel shows.
 * @param key - Session key.
 * @returns the JSON payload fields.
 */
function snapshot(key) {
  return {
    sessionId: key,
    ...stateOf(key),
    persistTtlMs: persistTtl(),
    persisted: persistedOf(),
    stale: staleRemembered(),
    modes: MODES,
    settings: settingsOf(),
    ...vocabulary(),
  }
}

/**
 * Answer one channel request.
 * @param request - the already-admitted request.
 * @returns the response.
 */
async function respond(request) {
  const crossOrigin = crossOriginOf(request)
  if (crossOrigin !== undefined) return json(crossOrigin, { ok: false, error: 'cross-origin request' })
  if (request.method !== 'GET' && request.method !== 'POST') return json(405, { ok: false, error: 'use GET or POST' })

  let body = {}
  if (request.method === 'POST') {
    try {
      const text = await request.text()
      const parsed = text === '' ? {} : JSON.parse(text)
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed
    } catch {
      return json(400, { ok: false, error: 'body must be JSON' })
    }
  }

  const url = new URL(request.url)
  const action = url.searchParams.get('action') ?? body.action ?? 'state'
  if (typeof action !== 'string' || !ACTIONS.has(action)) return json(400, { ok: false, error: `unknown action: ${String(action)}` })

  try {
    /* `settings` is Session-independent: the preferences apply to every Session at once, and the
       settings view needs them even before it knows which Session is open. */
    if (action === 'settings') {
      if (body.lifetime !== undefined || body.switch !== undefined) {
        const lifetime = body.lifetime === undefined ? undefined : setSetting('lifetime', body.lifetime)
        if (body.lifetime !== undefined && lifetime === undefined) return json(400, { ok: false, error: `unknown lifetime: ${String(body.lifetime)}` })
        const switching = body.switch === undefined ? undefined : setSetting('switch', body.switch)
        if (body.switch !== undefined && switching === undefined) return json(400, { ok: false, error: `unknown switch mode: ${String(body.switch)}` })
      }
      return json(200, { ok: true, settings: settingsOf(), ...vocabulary(), persistTtlMs: persistTtl(), persisted: persistedOf(), stale: staleRemembered() })
    }

    /* `restamp` is the bulk form of re-picking the remembered tier: it applies the current
       lifetime to every remembered Session, leaving the tally and the log alone. */
    if (action === 'restamp') {
      const restamped = restampRemembered()
      const key = keyOf(body.sessionId ?? url.searchParams.get('sessionId'))
      return json(200, {
        ok: true,
        restamped,
        sessionId: key ?? '',
        ...key === undefined ? {} : stateOf(key),
        persisted: persistedOf(),
        stale: staleRemembered(),
        settings: settingsOf(),
        modes: MODES,
        ...vocabulary(),
        persistTtlMs: persistTtl(),
      })
    }

    /* `forget` is the whole-store revoke: it needs no Session, because the point of the list is
       that the user may not remember which Session is exempt. */
    if (action === 'forget') {
      const revoked = forgetAll()
      return json(200, { ok: true, revoked, sessionId: keyOf(body.sessionId) ?? '', modes: MODES, ...vocabulary(), settings: settingsOf(), persisted: persistedOf(), stale: staleRemembered() })
    }

    const key = keyOf(body.sessionId ?? url.searchParams.get('sessionId'))
    if (key === undefined) return json(400, { ok: false, error: 'sessionId is required' })

    if (action === 'state') return json(200, { ok: true, ...snapshot(key) })
    if (action === 'clear') {
      clearLog(key)
      return json(200, { ok: true, ...snapshot(key) })
    }
    /* `set` carries the tier. `enabled` is still accepted from an older page, which only knew the
       two-state switch: on means the process-local tier, never the remembered one. */
    const wanted = typeof body.mode === 'string' ? body.mode : body.enabled === true ? 'memory' : 'off'
    if (!MODES.includes(wanted)) return json(400, { ok: false, error: `unknown mode: ${String(wanted)}` })
    setMode(key, wanted)
    return json(200, { ok: true, active: activeOf(key), mode: modeOf(key), ...snapshot(key) })
  } catch (error) {
    return json(500, { ok: false, error: error?.message ?? String(error) })
  }
}

/**
 * Mount the channel on the composition's shared `/api` channel.
 *
 * The registration waits for `connection` through a scoped inject, so a Host without a Web
 * carrier still loads the plugin (the switch simply has no UI there) and a composition that
 * grows the service later still gets the channel.
 * @param ctx - Host plugin context.
 */
export function registerChannel(ctx) {
  const mount = (scope) => {
    scope.effect(() => {
      try {
        return scope.connection.fetch.register({
          path: CHANNEL_PATH,
          methods: ['GET', 'POST'],
          requestBody: 'buffered',
          fetch: (request) => respond(request),
        })
      } catch (error) {
        /* A duplicate path means another mount already owns it; failing the fiber would take the
           answerer down with the channel. */
        scope.logger?.warn?.(`approve-all: ${CHANNEL_PATH} not registered: ${error?.message ?? error}`)
        return () => {}
      }
    }, `approve-all: ${CHANNEL_PATH}`)
  }
  if (typeof ctx.inject === 'function') ctx.inject(['connection'], mount)
}
