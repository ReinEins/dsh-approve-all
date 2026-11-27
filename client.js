/**
 * Client half of the approve-all bundle.
 *
 * Two seats, one shared live store:
 *  - `conversation.input.left` (session scope): a two-segment control. The left segment is the
 *    switch itself; the right segment opens the detail panel. They are separate buttons on
 *    purpose — flipping the blanket approval and inspecting what it already approved are
 *    different intents, and one hit target for both makes the count impossible to read.
 *  - `shell.overlay` (root scope): the detail panel. The overlay layer sits above every column
 *    and outside their scroll containers (the composer is a containing block for fixed
 *    descendants), so the panel is never clipped and never squeezes the composer row.
 *
 * The shipped approval card is a `factory` (`conversation.approval.card`, registrant WC), not a
 * slot, so nothing can be injected INSIDE that card without replacing shipped UI. The composer
 * tool row is the closest seat that is always visible in the Session the switch belongs to.
 *
 * State lives on the Host and is read over the bundle's own same-origin channel; nothing is
 * written to the Session log, so polling and toggling leave the conversation untouched.
 */

window.__ModuleLoader__.load({
  id: 'dsh-approve-all',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Services this module reads; every one must be present for the plugin to apply. */
    const inject = ['slots', 'locale']

    /** Silent Host channel: same origin, no Session event. Must match `channel.js`. */
    const CHANNEL = '/api/approve-all'

    /**
     * Answer shape this page expects. Must match `PROTOCOL` in `channel.js`.
     *
     * Host and Client halves reload by different mechanisms (a profile recomposition versus a
     * page refresh), so an out-of-date Host is a real failure mode rather than a hypothetical.
     * Comparing versions turns "the list is empty" into "restart the application".
     */
    const PROTOCOL = 2

    /** Locale namespace this module registers its strings under. */
    const NS = 'dsh-approve-all'

    /** Re-read cadence while the switch is on or the panel is open. */
    const POLL_FAST_MS = 1500

    /** Re-read cadence while the switch is off and nothing is watching closely. */
    const POLL_SLOW_MS = 6000

    /** English is the baseline locale; every other language falls back to it. */
    const DICT = {
      en: {
        offLabel: 'Allow all',
        onLabel: 'Allow all',
        approved: '{n} approved',
        approvedNone: 'none yet',
        titleOff: 'Automatically approve every approval request in this Session (resets when the app closes)',
        titleOn: 'On: every approval request in this Session is auto-approved. Click to turn the switch off.',
        ariaOff: 'Allow all approval requests in this Session: off',
        ariaOn: 'Allow all approval requests in this Session: on',
        details: 'What was auto-approved',
        detailsAria: 'Show the approval requests this Session auto-approved ({n})',
        failed: 'switch failed: {error}',
        panelTitle: 'Auto-approved requests',
        panelCount: '{n} in this Session',
        panelOn: 'switch on',
        panelOff: 'switch off',
        refresh: 'Refresh',
        close: 'Close',
        closeHint: 'Esc',
        loading: 'Loading…',
        empty: 'Nothing has been auto-approved in this Session yet.',
        clear: 'Clear the log',
        cleared: 'Log cleared',
        footerHint: 'Process-local only: the log and the switch are gone when the application closes.',
        noReason: 'no reason given',
        channelDown: 'The Host channel is unreachable, so the switch cannot be read.',
        staleHost: 'The Host half is still running an older build (protocol {have}, this page needs {want}). Restart DeepSeek Harness — a page refresh only reloads the page half.',
      },
      zh: {
        offLabel: '全部同意',
        onLabel: '全部同意',
        approved: '已通过 {n}',
        approvedNone: '还没有',
        titleOff: '本会话所有审批请求自动放行，不再弹出（应用关闭后失效）',
        titleOn: '已开启：本会话审批全部自动放行。点一下关闭。',
        ariaOff: '本会话全部同意：关',
        ariaOn: '本会话全部同意：开',
        details: '看看自动同意了哪些',
        detailsAria: '查看本会话已被自动放行的审批（{n} 个）',
        failed: '开关失败：{error}',
        panelTitle: '自动同意的审批',
        panelCount: '本会话共 {n} 个',
        panelOn: '开关：开',
        panelOff: '开关：关',
        refresh: '刷新',
        close: '关闭',
        closeHint: 'Esc',
        loading: '加载中…',
        empty: '本会话还没有自动放行过任何审批。',
        clear: '清空记录',
        cleared: '已清空',
        footerHint: '只存在内存里：应用关闭后记录和开关一起消失。',
        noReason: '没有给出原因',
        channelDown: '读不到 Host 通道，开关状态无法显示。',
        staleHost: '宿主侧还是旧版本（协议 {have}，这个页面需要 {want}）。请重启 DeepSeek Harness——刷新页面只会换掉页面这一半。',
      },
    }

    /**
     * Resolve one service, tolerating compositions that do not mount it.
     * @param ctx - client plugin context.
     * @param key - service key.
     * @returns the service or `undefined`.
     */
    function service(ctx, key) {
      try {
        const direct = ctx?.[key]
        if (direct !== undefined) return direct
        return ctx?.get?.(key)
      } catch {
        return undefined
      }
    }

    /** Replace `{name}` placeholders. */
    function render(template, params) {
      if (typeof template !== 'string') return String(template)
      if (params === undefined) return template
      return template.replace(/\{(\w+)\}/gu, (match, name) => (params[name] === undefined ? match : String(params[name])))
    }

    /** Current locale tag, normalized to a dictionary key. */
    let activeLocale = 'en'
    /** Translate one key with `{name}` placeholders. */
    let translate = (key, params) => render(DICT.en[key] ?? key, params)

    /** Components that must re-render when the active language changes. */
    const LOCALE_LISTENERS = new Set()

    /** Wake every mounted component after a language change. */
    function notifyLocale() {
      for (const listener of [...LOCALE_LISTENERS]) {
        try {
          listener()
        } catch (cause) {
          console.error('[approve-all] locale listener failed:', cause)
        }
      }
    }

    /**
     * Wire the Client locale service: register this module's dictionary, follow the active
     * language, and translate through the service when it answers.
     * @param ctx - client plugin context.
     * @param onChange - called when the active locale changes.
     * @returns a disposer.
     */
    function setupLocale(ctx, onChange) {
      const locale = service(ctx, 'locale')
      if (locale === undefined) return () => {}
      let stopRegistration = () => {}
      try {
        const registered = locale.register?.(NS, { en: DICT.en, zh: DICT.zh })
        if (typeof registered === 'function') stopRegistration = registered
      } catch (cause) {
        console.error('[approve-all] locale registration failed:', cause)
      }
      let bound
      try {
        bound = locale.bind?.(NS)
      } catch {
        bound = undefined
      }
      const sync = () => {
        let next = 'en'
        try {
          const active = locale.getLocale?.()?.active ?? locale.getSnapshot?.()?.active
          if (typeof active === 'string' && active !== '') next = active.toLowerCase().split('-')[0]
        } catch {
          next = 'en'
        }
        activeLocale = DICT[next] === undefined ? 'en' : next
        translate = (key, params) => {
          if (typeof bound === 'function') {
            try {
              const fromService = bound(key, params)
              if (typeof fromService === 'string' && fromService !== '' && fromService !== key) return fromService
            } catch {
              /* fall through to the local table */
            }
          }
          return render((DICT[activeLocale] ?? DICT.en)[key] ?? DICT.en[key] ?? key, params)
        }
        onChange()
      }
      sync()
      let stop = () => {}
      try {
        const disposer = locale.subscribe?.(sync)
        if (typeof disposer === 'function') stop = disposer
      } catch {
        /* no subscription surface; the initial sync still applies */
      }
      return () => {
        try {
          stop()
        } catch {
          /* ignore */
        }
        try {
          stopRegistration()
        } catch {
          /* ignore */
        }
      }
    }

    /**
     * Call the plugin's own HTTP channel.
     * @param payload - `{ action, sessionId, enabled? }`.
     * @returns the parsed `{ ok, enabled, approved, entries, error }` answer.
     */
    async function hostCall(payload) {
      if (typeof fetch !== 'function') throw new Error('fetch is unavailable')
      const response = await fetch(CHANNEL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'same-origin',
      })
      if (response.ok !== true) throw new Error(`channel answered HTTP ${response.status}`)
      const answer = await response.json()
      if (answer === null || typeof answer !== 'object') throw new Error('channel answered non-JSON')
      if (answer.ok === false) throw new Error(String(answer.error ?? 'channel refused'))
      /* A Host still running a build that predates the field the comparison needs would answer
         `approved` without `entries`, which looks exactly like "nothing to show". Name the real
         cause instead of displaying an empty list. */
      if (Number(answer.protocol ?? 0) < PROTOCOL) {
        throw new Error(translate('staleHost', { have: Number(answer.protocol ?? 0), want: PROTOCOL }))
      }
      return answer
    }

    /** One live snapshot per Session, shared by the control and the panel. */
    const LIVE = new Map()

    /**
     * Fetch-or-create the live entry for one Session.
     * @param sessionId - Session key.
     * @returns the entry.
     */
    function liveFor(sessionId) {
      let entry = LIVE.get(sessionId)
      if (entry === undefined) {
        entry = {
          state: { enabled: false, approved: 0, entries: [] },
          error: undefined,
          listeners: new Set(),
          timer: undefined,
          fast: 0,
          live: true,
        }
        LIVE.set(sessionId, entry)
      }
      return entry
    }

    /**
     * Adopt one Host answer and wake every subscriber.
     * @param entry - the live entry.
     * @param answer - the channel answer.
     */
    function adopt(entry, answer) {
      entry.state = {
        enabled: answer.enabled === true,
        approved: Number(answer.approved ?? 0),
        entries: Array.isArray(answer.entries) ? answer.entries : [],
      }
      entry.error = undefined
      for (const listener of [...entry.listeners]) {
        try {
          listener()
        } catch (cause) {
          console.error('[approve-all] live listener failed:', cause)
        }
      }
    }

    /**
     * Report one failure to every subscriber without dropping the last good snapshot.
     * @param entry - the live entry.
     * @param cause - the thrown value.
     */
    function failWith(entry, cause) {
      entry.error = cause?.message ?? String(cause)
      for (const listener of [...entry.listeners]) {
        try {
          listener()
        } catch {
          /* a broken subscriber must not stop the others */
        }
      }
    }

    /**
     * Read the Host once for one Session.
     * @param sessionId - Session key.
     * @returns the live entry.
     */
    async function read(sessionId) {
      const entry = liveFor(sessionId)
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return entry
      try {
        adopt(entry, await hostCall({ action: 'state', sessionId }))
      } catch (cause) {
        failWith(entry, cause)
      }
      return entry
    }

    /**
     * (Re)arm the single poll for one Session.
     *
     * One timer per Session, however many components are watching: the control and the panel
     * must never fight over the same number.
     * @param sessionId - Session key.
     */
    function schedule(sessionId) {
      const entry = liveFor(sessionId)
      if (entry.timer !== undefined) {
        clearTimeout(entry.timer)
        entry.timer = undefined
      }
      if (!entry.live || entry.listeners.size === 0) return
      const delay = entry.state.enabled || entry.fast > 0 ? POLL_FAST_MS : POLL_SLOW_MS
      entry.timer = setTimeout(() => {
        entry.timer = undefined
        void read(sessionId).then(() => schedule(sessionId))
      }, delay)
    }

    /**
     * Subscribe a component to one Session's live state.
     * @param sessionId - Session key, or `undefined` while the Session is unknown.
     * @returns the current snapshot.
     */
    function useLive(sessionId) {
      const entry = sessionId === undefined ? undefined : liveFor(sessionId)
      const [snapshot, setSnapshot] = React.useState(() => ({
        state: entry?.state ?? { enabled: false, approved: 0, entries: [] },
        error: entry?.error,
      }))
      React.useEffect(() => {
        if (sessionId === undefined) return undefined
        const live = liveFor(sessionId)
        const listener = () => setSnapshot({ state: live.state, error: live.error })
        live.listeners.add(listener)
        listener()
        if (live.timer === undefined) void read(sessionId).then(() => schedule(sessionId))
        else schedule(sessionId)
        return () => {
          live.listeners.delete(listener)
          if (live.listeners.size === 0) schedule(sessionId)
        }
      }, [sessionId])
      return snapshot
    }

    /** Panel visibility and which Session owns it; the overlay is root scoped. */
    const PANEL = { open: false, sessionId: undefined, listeners: new Set() }

    /**
     * Patch the panel state and wake its subscribers.
     * @param patch - fields to change.
     */
    function patchPanel(patch) {
      Object.assign(PANEL, patch)
      for (const listener of [...PANEL.listeners]) {
        try {
          listener()
        } catch (cause) {
          console.error('[approve-all] panel listener failed:', cause)
        }
      }
    }

    /**
     * Subscribe a component to the panel state.
     * @returns the current panel state.
     */
    function usePanel() {
      const [, bump] = React.useState(0)
      React.useEffect(() => {
        const listener = () => bump((value) => value + 1)
        PANEL.listeners.add(listener)
        return () => {
          PANEL.listeners.delete(listener)
        }
      }, [])
      return PANEL
    }

    /** Theme-token CSS; every token degrades to a neutral value outside the shell. */
    const CSS = `
.dsh-approve-all{display:inline-flex;align-items:center;border-radius:6px;overflow:hidden;background:0 0}
.dsh-approve-all[data-on="true"]{background:var(--dsw-alias-bg-layer-1,#f3f4f6)}
.dsh-approve-all-seg{
  display:inline-flex;align-items:center;gap:6px;padding:1px 8px;
  border:none;background:0 0;color:var(--dsw-alias-label-secondary,#4b5563);
  font-family:inherit;font-size:13px;line-height:20px;font-variant-numeric:tabular-nums;
  white-space:nowrap;cursor:pointer;
}
.dsh-approve-all-seg:hover{background:var(--dsw-alias-bg-layer-1,#f3f4f6);color:var(--dsw-alias-label-primary,#111827)}
.dsh-approve-all-seg:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#247bbf);outline-offset:-2px}
.dsh-approve-all-seg[data-on="true"]{color:var(--dsw-alias-brand-primary,#247bbf)}
.dsh-approve-all-seg[data-busy="true"]{opacity:.6;cursor:progress}
.dsh-approve-all-seg[data-muted="true"]{color:var(--dsw-alias-label-secondary,#6b7280);opacity:.85}
.dsh-approve-all-gap{width:1px;height:12px;background:var(--dsw-alias-border-l2,#d1d5db);flex:0 0 auto}
.dsh-approve-all-backdrop{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(0,0,0,.28);pointer-events:auto}
.dsh-approve-all-panel{
  width:min(560px,100%);max-height:min(70vh,560px);display:flex;flex-direction:column;
  border-radius:12px;background:var(--dsw-alias-bg-layer-2,#fff);
  color:var(--dsw-alias-label-primary,#111827);
  box-shadow:0 16px 48px rgba(0,0,0,.24);border:1px solid var(--dsw-alias-border-l1,#e5e7eb);
  font-family:inherit;font-size:13px;overflow:hidden;
}
.dsh-approve-all-head{display:flex;align-items:center;gap:8px;padding:12px 12px 8px 16px}
.dsh-approve-all-title{font-weight:600;font-size:14px}
.dsh-approve-all-sub{color:var(--dsw-alias-label-secondary,#6b7280);font-weight:400}
.dsh-approve-all-spacer{flex:1 1 auto}
.dsh-approve-all-icon{
  width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;
  border:none;border-radius:6px;background:0 0;color:var(--dsw-alias-label-secondary,#4b5563);
  font-family:inherit;font-size:14px;line-height:1;cursor:pointer;
}
.dsh-approve-all-icon:hover{background:var(--dsw-alias-bg-layer-1,#f3f4f6);color:var(--dsw-alias-label-primary,#111827)}
.dsh-approve-all-list{flex:1 1 auto;overflow-y:auto;padding:0 8px 8px;display:flex;flex-direction:column;gap:2px}
.dsh-approve-all-row{display:flex;gap:10px;padding:7px 8px;border-radius:8px;align-items:baseline}
.dsh-approve-all-row:hover{background:var(--dsw-alias-bg-layer-1,#f8f9fa)}
.dsh-approve-all-time{flex:0 0 auto;color:var(--dsw-alias-label-secondary,#8b93a1);font-variant-numeric:tabular-nums;font-size:12px}
.dsh-approve-all-tool{flex:0 0 auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:var(--dsw-alias-label-primary,#111827)}
.dsh-approve-all-why{flex:1 1 auto;color:var(--dsw-alias-label-secondary,#4b5563);min-width:0;overflow-wrap:anywhere}
.dsh-approve-all-empty{padding:24px 16px;color:var(--dsw-alias-label-secondary,#8b93a1);text-align:center}
.dsh-approve-all-foot{display:flex;align-items:center;gap:8px;padding:8px 16px 12px;border-top:1px solid var(--dsw-alias-border-l1,#e5e7eb);color:var(--dsw-alias-label-secondary,#8b93a1);font-size:12px}
.dsh-approve-all-btn{
  border:1px solid var(--dsw-alias-border-l2,#d1d5db);border-radius:6px;background:0 0;
  color:var(--dsw-alias-label-secondary,#4b5563);font-family:inherit;font-size:12px;line-height:18px;
  padding:2px 8px;cursor:pointer;
}
.dsh-approve-all-btn:hover{background:var(--dsw-alias-bg-layer-1,#f3f4f6);color:var(--dsw-alias-label-primary,#111827)}
.dsh-approve-all-err{color:var(--dsw-alias-state-error-primary,#c0392b)}
`

    /** Inline styles that must follow runtime values rather than the stylesheet. */
    const S = {
      dot: {
        display: 'inline-block',
        width: '7px',
        height: '7px',
        borderRadius: '50%',
        background: 'var(--dsw-alias-border-l2, #d1d5db)',
        flex: '0 0 auto',
      },
      dotOn: { background: 'var(--dsw-alias-brand-primary, #247bbf)' },
    }

    /** Components that must re-render when the active language changes. */
    function useLocaleBump() {
      const [, bump] = React.useState(0)
      React.useEffect(() => {
        const listener = () => bump((value) => value + 1)
        LOCALE_LISTENERS.add(listener)
        return () => {
          LOCALE_LISTENERS.delete(listener)
        }
      }, [])
    }

    /**
     * Format one entry's timestamp for the panel.
     * @param at - epoch milliseconds.
     * @returns `HH:MM:SS`, or an empty string when the value is unusable.
     */
    function clockOf(at) {
      const value = Number(at)
      if (!Number.isFinite(value)) return ''
      try {
        return new Date(value).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      } catch {
        return ''
      }
    }

    /**
     * Best available human text for one entry, in the active language.
     * @param entry - one logged request.
     * @returns a non-empty description.
     */
    function whyOf(entry) {
      const display = entry?.display
      if (display !== null && typeof display === 'object') {
        const localized = display[activeLocale] ?? display.en
        if (typeof localized === 'string' && localized !== '') return localized
      }
      if (typeof entry?.reason === 'string' && entry.reason !== '') return entry.reason
      return translate('noReason')
    }

    /**
     * The two-segment control in the composer tool row.
     *
     * Left segment = the switch. Right segment = the log. They are separate buttons because a
     * single hit target makes "turn it off" and "show me what it did" collide.
     * @param props - slot props; `sessionId` names the Session the switch belongs to.
     */
    function ApproveAllControl(props) {
      const sessionId = props.sessionId
      const { state, error } = useLive(sessionId)
      const panel = usePanel()
      const [busy, setBusy] = React.useState(false)
      useLocaleBump()

      if (sessionId === undefined) return null

      const enabled = state.enabled === true
      const count = Number(state.approved ?? 0)
      const open = panel.open === true && panel.sessionId === sessionId

      const toggle = async () => {
        if (busy) return
        setBusy(true)
        try {
          const answer = await hostCall({ action: 'set', sessionId, enabled: !enabled })
          adopt(liveFor(sessionId), answer)
        } catch (cause) {
          failWith(liveFor(sessionId), cause)
        } finally {
          setBusy(false)
          schedule(sessionId)
        }
      }

      return h(
        React.Fragment,
        null,
        h('style', { key: 'approve-all-css' }, CSS),
        h(
          'div',
          { className: 'dsh-approve-all', 'data-on': enabled ? 'true' : 'false' },
          h(
            'button',
            {
              type: 'button',
              key: 'switch',
              className: 'dsh-approve-all-seg',
              'data-on': enabled ? 'true' : 'false',
              'data-busy': busy ? 'true' : 'false',
              'aria-pressed': enabled,
              'aria-label': enabled ? translate('ariaOn') : translate('ariaOff'),
              title: error !== undefined ? translate('failed', { error }) : enabled ? translate('titleOn') : translate('titleOff'),
              onClick: () => void toggle(),
            },
            h('span', { style: enabled ? { ...S.dot, ...S.dotOn } : S.dot, 'aria-hidden': true }),
            enabled ? translate('onLabel') : translate('offLabel'),
          ),
          h('span', { key: 'gap', className: 'dsh-approve-all-gap', 'aria-hidden': true }),
          h(
            'button',
            {
              type: 'button',
              key: 'details',
              className: 'dsh-approve-all-seg',
              'data-muted': count === 0 ? 'true' : 'false',
              'aria-haspopup': 'dialog',
              'aria-expanded': open,
              'aria-label': translate('detailsAria', { n: count }),
              title: translate('details'),
              onClick: () => patchPanel({ open: !open, sessionId }),
            },
            count === 0 ? translate('approvedNone') : translate('approved', { n: count }),
            h('span', { 'aria-hidden': true, style: { opacity: 0.55 } }, '▸'),
          ),
        ),
      )
    }

    /**
     * The detail panel in the frame-wide overlay layer.
     *
     * The overlay is root scoped, so the visible Session comes from the panel state rather than
     * from props. While it is open the shared poll runs at the fast cadence, so a request the
     * agent answers during an inspection shows up without reopening the panel.
     * @param props - slot props; unused beyond theme.
     */
    function ApproveAllPanel(props) {
      void props
      const panel = usePanel()
      const sessionId = panel.sessionId
      const open = panel.open === true
      const { state, error } = useLive(open ? sessionId : undefined)
      const [busy, setBusy] = React.useState(false)
      const panelRef = React.useRef(null)
      const restoreFocusRef = React.useRef(undefined)
      const [notice, setNotice] = React.useState(undefined)
      useLocaleBump()

      const close = React.useCallback(() => patchPanel({ open: false }), [])

      React.useEffect(() => {
        if (!open || sessionId === undefined) return undefined
        const entry = liveFor(sessionId)
        entry.fast += 1
        void read(sessionId).then(() => schedule(sessionId))
        return () => {
          entry.fast = Math.max(0, entry.fast - 1)
          schedule(sessionId)
        }
      }, [open, sessionId])

      React.useEffect(() => {
        if (!open) return undefined
        restoreFocusRef.current = document.activeElement
        const node = panelRef.current
        if (node !== null) node.focus?.()
        return () => {
          const previous = restoreFocusRef.current
          restoreFocusRef.current = undefined
          if (previous !== null && previous !== undefined && typeof previous.focus === 'function') previous.focus()
        }
      }, [open])

      React.useEffect(() => {
        if (!open) return undefined
        const onKey = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            close()
          }
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
      }, [open, close])

      React.useEffect(() => {
        setNotice(undefined)
      }, [open])

      if (!open || sessionId === undefined) return null

      const entries = Array.isArray(state.entries) ? state.entries : []
      const enabled = state.enabled === true

      const clear = async () => {
        if (busy) return
        setBusy(true)
        try {
          adopt(liveFor(sessionId), await hostCall({ action: 'clear', sessionId }))
          setNotice(translate('cleared'))
        } catch (cause) {
          failWith(liveFor(sessionId), cause)
        } finally {
          setBusy(false)
          schedule(sessionId)
        }
      }

      const rows = [...entries].reverse().map((entry, index) => {
        const at = clockOf(entry?.at)
        return h(
          'div',
          { key: `${String(entry?.at ?? index)}-${index}`, className: 'dsh-approve-all-row', title: entry?.callId === undefined ? undefined : String(entry.callId) },
          h('span', { className: 'dsh-approve-all-time' }, at),
          h('span', { className: 'dsh-approve-all-tool' }, String(entry?.tool ?? 'tool')),
          h('span', { className: 'dsh-approve-all-why' }, whyOf(entry)),
        )
      })

      return h(
        'div',
        {
          className: 'dsh-approve-all-backdrop',
          role: 'presentation',
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) close()
          },
        },
        h(
          'div',
          {
            ref: panelRef,
            className: 'dsh-approve-all-panel',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': translate('panelTitle'),
            tabIndex: -1,
          },
          h(
            'div',
            { className: 'dsh-approve-all-head' },
            h('span', { className: 'dsh-approve-all-title' }, translate('panelTitle')),
            h(
              'span',
              { className: 'dsh-approve-all-sub' },
              `${translate('panelCount', { n: entries.length })} · ${enabled ? translate('panelOn') : translate('panelOff')}`,
            ),
            h('span', { className: 'dsh-approve-all-spacer' }),
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-approve-all-icon',
                title: translate('refresh'),
                'aria-label': translate('refresh'),
                onClick: () => void read(sessionId).then(() => schedule(sessionId)),
              },
              '↻',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-approve-all-icon',
                title: `${translate('close')} (${translate('closeHint')})`,
                'aria-label': translate('close'),
                onClick: close,
              },
              '✕',
            ),
          ),
          h(
            'div',
            { className: 'dsh-approve-all-list' },
            rows.length === 0 ? h('div', { className: 'dsh-approve-all-empty' }, translate('empty')) : rows,
          ),
          h(
            'div',
            { className: 'dsh-approve-all-foot' },
            h(
              'button',
              { type: 'button', className: 'dsh-approve-all-btn', disabled: busy, onClick: () => void clear() },
              translate('clear'),
            ),
            error === undefined ? null : h('span', { className: 'dsh-approve-all-err' }, translate('failed', { error })),
            notice === undefined ? null : h('span', null, notice),
            h('span', { className: 'dsh-approve-all-spacer' }),
            h('span', null, translate('footerHint')),
          ),
        ),
      )
    }

    /**
     * Client plugin body: follow the locale, register the control and the panel.
     * @param ctx - client root context.
     */
    function apply(ctx) {
      ctx.effect(() => setupLocale(ctx, notifyLocale), 'approve-all: locale')
      ctx.slots.inject('conversation.input.left', () =>
        ctx.slots.register({ name: 'conversation.input.left', id: 'approve-all', order: 20 }, (props) =>
          h(ApproveAllControl, props),
        ),
      )
      ctx.slots.inject('shell.overlay', () =>
        ctx.slots.register({ name: 'shell.overlay', id: 'approve-all.panel', order: 75 }, (props) => h(ApproveAllPanel, props)),
      )
    }

    return { apply, inject }
  },
})
