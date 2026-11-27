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

import { clearLog, disable, enable, keyOf, stateOf } from './store.js'

/** Absolute path on the shared `/api` channel; the Client half uses the same literal. */
export const CHANNEL_PATH = '/api/approve-all'

/**
 * Answer shape this module speaks.
 *
 * The Client half and the Host half are reloaded by different mechanisms: the browser takes a
 * page refresh, while a linked Host package only reloads on a profile recomposition. Without a
 * version on every answer, a stale Host that predates a field would look like a working one that
 * simply had nothing to report. Bump this whenever the answer gains a field the Client needs.
 */
export const PROTOCOL = 2

/** Actions the channel accepts. */
const ACTIONS = new Set(['state', 'set', 'clear'])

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

  const key = keyOf(body.sessionId ?? url.searchParams.get('sessionId'))
  if (key === undefined) return json(400, { ok: false, error: 'sessionId is required' })

  try {
    if (action === 'state') return json(200, { ok: true, sessionId: key, ...stateOf(key) })
    if (action === 'clear') {
      clearLog(key)
      return json(200, { ok: true, sessionId: key, ...stateOf(key) })
    }
    const wanted = body.enabled === true
    if (wanted) enable(key)
    else disable(key)
    return json(200, { ok: true, sessionId: key, ...stateOf(key) })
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