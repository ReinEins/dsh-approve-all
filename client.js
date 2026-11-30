/**
 * Client half of the approve-all bundle.
 *
 * Three seats, one shared live store:
 *  - `conversation.input.left` (session scope): the chip. Left segment is the switch, middle
 *    segment opens the log, and the gear on the right opens the settings view. They are separate
 *    buttons on purpose — flipping the blanket approval, inspecting what it already approved, and
 *    changing how the thing behaves are three different intents, and one hit target for all of
 *    them makes the count impossible to read.
 *  - `shell.overlay` (root scope), `approve-all.panel`: two views with one subject each. The log
 *    lists what was auto-approved in THIS Session; the settings view holds everything that is not
 *    this Session's own history — how the mode is picked, which mode, how long a remembered grant
 *    lasts, and the list of remembered Sessions. The overlay layer sits above every column and
 *    outside their scroll containers (the composer is a containing block for fixed descendants),
 *    so the panel is never clipped and never squeezes the composer row.
 *  - `shell.overlay` (root scope), `approve-all.menu`: the anchored mode popover used when the
 *    user prefers picking the mode straight from the chip.
 *
 * The shipped approval card is a `factory` (`conversation.approval.card`, registrant WC), not a
 * slot, so nothing can be injected INSIDE that card without replacing shipped UI. The composer
 * tool row is the closest seat that is always visible in the Session the switch belongs to.
 *
 * Two preferences live in the settings view: how long a remembered grant lasts (12 h / 24 h /
 * until revoked, default 24 h) and how the three modes are picked (panel / click cycle / click
 * menu, default panel). Both belong to the user, not to one Session, so they persist with the
 * grants — while the log follows the mode: a process-local grant is never written to disk.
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
    const PROTOCOL = 5

    /** Locale namespace this module registers its strings under. */
    const NS = 'dsh-approve-all'

    /** Re-read cadence while the switch is on or a panel is open. */
    const POLL_FAST_MS = 1500

    /** Re-read cadence while the switch is off and nothing is watching closely. */
    const POLL_SLOW_MS = 6000

    /** The three tiers, in the order every chooser offers them. */
    const MODE_OFF = 'off'
    const MODE_MEMORY = 'memory'
    const MODE_PERSIST = 'persist'
    const TIER_ORDER = [MODE_OFF, MODE_MEMORY, MODE_PERSIST]

    /** How the tiers are picked. Must match `SWITCH_MODES` in `store.js`. */
    const SWITCH_PANEL = 'panel'
    const SWITCH_CYCLE = 'cycle'
    const SWITCH_MENU = 'menu'

    /** Fallback vocabulary, replaced by whatever the Host reports. */
    const DEFAULT_LIFETIMES = [
      { id: '12h', ms: 12 * 60 * 60 * 1000 },
      { id: '24h', ms: 24 * 60 * 60 * 1000 },
      { id: 'forever', ms: null },
    ]
    const DEFAULT_SWITCH_MODES = [SWITCH_PANEL, SWITCH_CYCLE, SWITCH_MENU]

    /** English is the baseline locale; every other language falls back to it. */
    const DICT = {
      en: {
        offLabel: 'Allow all',
        onLabel: 'Allow all',
        approved: '{n} approved',
        approvedNone: 'none yet',
        titleOff: 'Automatically approve every approval request in this Session (this run only)',
        titleOn: 'On for this run: every approval request in this Session is auto-approved. Click to turn the switch off.',
        titlePersist: 'On and remembered: this Session stays exempt after a restart until {time}. Click to turn the switch off.',
        titlePersistForever: 'On and remembered: this Session stays exempt after a restart until you revoke it. Click to turn the switch off.',
        ariaOff: 'Allow all approval requests in this Session: off',
        ariaOn: 'Allow all approval requests in this Session: on',
        ariaPersist: 'Allow all approval requests in this Session: on and remembered until {time}',
        ariaPersistForever: 'Allow all approval requests in this Session: on and remembered until revoked',
        details: 'What was auto-approved',
        detailsAria: 'Show the approval requests this Session auto-approved ({n})',
        settings: 'Settings',
        settingsAria: 'Approve-all settings',
        failed: 'switch failed: {error}',
        panelTitle: 'Auto-approved requests',
        panelCount: '{n} in this Session',
        refresh: 'Refresh',
        close: 'Close',
        closeHint: 'Esc',
        loading: 'Loading…',
        empty: 'Nothing has been auto-approved in this Session yet.',
        clear: 'Clear the log',
        cleared: 'Log cleared',
        rememberedTitle: 'Remembered Sessions',
        rememberedEmpty: 'No Session is remembered across restarts.',
        rememberedUntil: 'until {time}',
        untilRevoked: 'until revoked',
        revoke: 'Revoke',
        revokeAll: 'Revoke all',
        revoked: 'Revoked {n}',
        revokeFailed: 'Could not revoke: {error}',
        footerMemory: 'Process-local: the switch and the log disappear when the application closes.',
        footerPersist: 'Remembered until {time}: written to grants.json under DSH_HOME, with its log.',
        footerPersistForever: 'Remembered until revoked: written to grants.json under DSH_HOME, with its log.',
        noReason: 'no reason given',
        channelDown: 'The Host channel is unreachable, so the switch cannot be read.',
        staleHost: 'The Host half is still running an older build (protocol {have}, this page needs {want}). Restart DeepSeek Harness — a page refresh only reloads the page half.',
        settingsTitle: 'Settings',
        settingsSub: 'The switch style and the lifetime apply to every Session; the mode changes only this one.',
        lifeTitle: 'Remember a Session for how long',
        life12h: '12 hours',
        life24h: '24 hours',
        lifeForever: 'Until revoked',
        life12hHint: 'A remembered grant ends by itself half a day later.',
        life24hHint: 'A remembered grant ends by itself one day later. The default.',
        lifeForeverHint: 'A remembered grant lasts until you revoke it. It is listed in the panel, so it can be revoked without opening that Session.',
        lifeHint: 'Applies to Sessions you remember from now on. Grants already remembered keep their own deadline. To change one, pick "Remember" again in the section above, or use "Move all" below. Remembered grants and their logs live in grants.json under DSH_HOME.',
        modeTitle: 'Choose the mode',
        modeOff: 'Off',
        modeMemory: 'This run',
        modePersist: 'Remember',
        modePersistNamed: 'Remember · {life}',
        modePersistAria: 'Remember this Session: stays exempt after a restart until {time}',
        modeOffHint: 'Every request asks as usual.',
        modeMemoryHint: 'Auto-approved until the application closes. Nothing is written to disk.',
        modePersistHint: 'Auto-approved across restarts until {time}. Turning the switch off revokes it immediately.',
        modePersistHintForever: 'Auto-approved across restarts until you revoke it. Turning the switch off revokes it immediately.',
        modeHint: 'This Session only. A "remember" grant keeps the deadline it was created with.',
        switchTitle: 'How to pick the mode',
        switchPanel: 'Panel',
        switchCycle: 'Click cycle',
        switchMenu: 'Click menu',
        switchPanelHint: 'The left segment only flips between off and this run; to remember the Session, pick it in the settings view, or change this to cycle/menu. The default.',
        switchCycleHint: 'Each click steps off → this run → remember → off, and the segment shows the mode it is in. Remembering is one click away.',
        switchMenuHint: 'The left segment opens a small menu listing the three modes.',
        timestampOf: 'Saved',
        staleTitle: 'Still on an older lifetime',
        staleBody: '{n} remembered Session(s) keep a deadline set before this choice.',
        staleApply: 'Move all to {life}',
        staleDone: 'Updated {n}',
        grantLifeMismatch: 'This Session is remembered with {have}; the "Remember · {want}" button restarts its countdown.',
      },
      zh: {
        offLabel: '全部同意',
        onLabel: '全部同意',
        approved: '已通过 {n}',
        approvedNone: '还没有',
        titleOff: '本会话所有审批请求自动放行，不再弹出（仅本次运行）',
        titleOn: '已开启（仅本次运行）：本会话审批全部自动放行。点一下关闭。',
        titlePersist: '已开启并记住：重启后本会话仍免审批，直到 {time}。点一下关闭。',
        titlePersistForever: '已开启并记住：重启后本会话仍免审批，直到你撤销。点一下关闭。',
        ariaOff: '本会话全部同意：关',
        ariaOn: '本会话全部同意：开',
        ariaPersist: '本会话全部同意：开，并记住到 {time}',
        ariaPersistForever: '本会话全部同意：开，并记住到撤销为止',
        details: '看看自动同意了哪些',
        detailsAria: '查看本会话已被自动放行的审批（{n} 个）',
        settings: '设置',
        settingsAria: '全部同意的设置',
        failed: '开关失败：{error}',
        panelTitle: '自动同意的审批',
        panelCount: '本会话共 {n} 个',
        refresh: '刷新',
        close: '关闭',
        closeHint: 'Esc',
        loading: '加载中…',
        empty: '本会话还没有自动放行过任何审批。',
        clear: '清空记录',
        cleared: '已清空',
        rememberedTitle: '记住的会话',
        rememberedEmpty: '没有会话被记住。',
        rememberedUntil: '到 {time}',
        untilRevoked: '直到撤销',
        revoke: '撤销',
        revokeAll: '全部撤销',
        revoked: '已撤销 {n} 个',
        revokeFailed: '撤销失败：{error}',
        footerMemory: '只存在内存里：应用关闭后开关和记录一起消失。',
        footerPersist: '记住到 {time}：连记录一起写进 DSH_HOME 下的 grants.json。',
        footerPersistForever: '记住到撤销为止：连记录一起写进 DSH_HOME 下的 grants.json。',
        noReason: '没有给出原因',
        channelDown: '读不到 Host 通道，开关状态无法显示。',
        staleHost: '宿主侧还是旧版本（协议 {have}，这个页面需要 {want}）。请重启 DeepSeek Harness——刷新页面只会换掉页面这一半。',
        settingsTitle: '设置',
        settingsSub: '切换方式、期限对所有会话生效；模式只改当前会话。',
        lifeTitle: '记住的会话免审批多久',
        life12h: '12 小时',
        life24h: '24 小时',
        lifeForever: '长久（直到撤销）',
        life12hHint: '记住的授权半天后自动失效。',
        life24hHint: '记住的授权一天后自动失效。默认。',
        lifeForeverHint: '记住的授权一直有效，直到你撤销。它会出现在面板的「记住的会话」里，不用打开那个会话也能撤销。',
        lifeHint: '对之后选择的「记住」生效；已经记住的会话保留自己的期限。要更新期限：回面板上一条再点一次「记住」按钮，或直接用下面的「全部改为」。记住的授权和它的记录都存在 DSH_HOME 下的 grants.json 里。',
        modeTitle: '选择模式',
        modeOff: '关闭',
        modeMemory: '仅本次运行',
        modePersist: '记住',
        modePersistNamed: '记住 · {life}',
        modePersistAria: '记住本会话：重启后仍免审批，直到 {time}',
        modeOffHint: '照常逐条询问。',
        modeMemoryHint: '自动放行，应用关闭即失效，不写磁盘。',
        modePersistHint: '自动放行，写进磁盘，重启后仍有效，直到 {time}。关掉开关就立刻撤销。',
        modePersistHintForever: '自动放行，写进磁盘，重启后仍有效，直到你撤销。关掉开关就立刻撤销。',
        modeHint: '只影响这个会话。选「记住」时，期限在那一刻固定。',
        switchTitle: '怎么切换模式',
        switchPanel: '面板顶部',
        switchCycle: '点按钮循环',
        switchMenu: '点按钮弹菜单',
        switchPanelHint: '左侧按钮只在「关闭」和「仅本次运行」之间切换；想记住这个会话，去设置页选「记住」，或者把这里改成循环/弹菜单。默认。',
        switchCycleHint: '每点一次按 关闭 → 仅本次运行 → 记住 → 关闭 循环，按钮文字就是当前模式。离写磁盘只有一次点击。',
        switchMenuHint: '左侧按钮弹出三个模式的小菜单。',
        timestampOf: '已保存',
        staleTitle: '仍用旧期限',
        staleBody: '有 {n} 个已记住的会话，用的还是改这次设置之前的期限。',
        staleApply: '全部改为 {life}',
        staleDone: '已更新 {n} 个',
        grantLifeMismatch: '这个会话记住时用的是 {have}；点「记住 · {want}」按钮会从此刻起重算。',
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
     * @param payload - `{ action, sessionId?, mode?, lifetime?, switch? }`.
     * @returns the parsed answer.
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

    /* ------------------------------------------------------------------ preferences */

    /**
     * The two preferences plus the vocabulary the Host reports for them.
     *
     * Kept at module scope rather than in one live entry: they belong to the user, not to a
     * Session, so a preference picked in one Session must be visible in the next one without
     * waiting for a poll.
     */
    const SETTINGS = {
      lifetime: '24h',
      switchUi: SWITCH_PANEL,
      lifetimes: DEFAULT_LIFETIMES,
      switchModes: DEFAULT_SWITCH_MODES,
    }

    /** Components that must re-render when a preference changes. */
    const SETTINGS_LISTENERS = new Set()

    /** Wake every mounted component after a preference change. */
    function notifySettings() {
      for (const listener of [...SETTINGS_LISTENERS]) {
        try {
          listener()
        } catch (cause) {
          console.error('[approve-all] settings listener failed:', cause)
        }
      }
    }

    /**
     * Adopt the preference fields of one channel answer.
     *
     * Every answer carries them, so a page that only ever polls state still renders the settings
     * view correctly — and a Host that adds a lifetime needs no page change.
     * @param answer - the channel answer.
     * @returns `true` when something actually changed.
     */
    function adoptSettings(answer) {
      let changed = false
      const settings = answer?.settings
      if (settings !== null && typeof settings === 'object') {
        if (typeof settings.lifetime === 'string' && settings.lifetime !== SETTINGS.lifetime) {
          SETTINGS.lifetime = settings.lifetime
          changed = true
        }
        if (typeof settings.switchUi === 'string' && settings.switchUi !== SETTINGS.switchUi) {
          SETTINGS.switchUi = settings.switchUi
          changed = true
        }
      }
      if (Array.isArray(answer?.lifetimes) && answer.lifetimes.length > 0) {
        const rows = answer.lifetimes.filter((row) => row !== null && typeof row === 'object' && typeof row.id === 'string')
        if (rows.length > 0 && JSON.stringify(rows) !== JSON.stringify(SETTINGS.lifetimes)) {
          SETTINGS.lifetimes = rows
          changed = true
        }
      }
      if (Array.isArray(answer?.switchModes) && answer.switchModes.length > 0) {
        const rows = answer.switchModes.filter((row) => typeof row === 'string')
        if (rows.length > 0 && JSON.stringify(rows) !== JSON.stringify(SETTINGS.switchModes)) {
          SETTINGS.switchModes = rows
          changed = true
        }
      }
      if (changed) notifySettings()
      return changed
    }

    /**
     * Subscribe a component to the preference state.
     * @returns the live preference object (read-only by convention).
     */
    function useSettings() {
      const [, bump] = React.useState(0)
      React.useEffect(() => {
        const listener = () => bump((value) => value + 1)
        SETTINGS_LISTENERS.add(listener)
        return () => {
          SETTINGS_LISTENERS.delete(listener)
        }
      }, [])
      return SETTINGS
    }

    /* ------------------------------------------------------------------ live state */

    /** One live snapshot per Session, shared by the chip and the panels. */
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
          state: { mode: MODE_OFF, enabled: false, approved: 0, entries: [], persisted: [], stale: [] },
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
      const mode = typeof answer.mode === 'string' ? answer.mode : answer.enabled === true ? MODE_MEMORY : MODE_OFF
      entry.state = {
        mode,
        enabled: mode !== MODE_OFF,
        forever: answer.forever === true,
        approved: Number(answer.approved ?? 0),
        entries: Array.isArray(answer.entries) ? answer.entries : [],
        until: Number.isFinite(Number(answer.until)) ? Number(answer.until) : undefined,
        life: typeof answer.life === 'string' ? answer.life : undefined,
        persisted: Array.isArray(answer.persisted) ? answer.persisted : entry.state.persisted,
        stale: Array.isArray(answer.stale) ? answer.stale : [],
      }
      entry.error = undefined
      adoptSettings(answer)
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
     * One timer per Session, however many components are watching: the chip and the panels must
     * never fight over the same number.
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
        state: entry?.state ?? { mode: MODE_OFF, enabled: false, approved: 0, entries: [], persisted: [], stale: [] },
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

    /* ------------------------------------------------------------------ overlay state */

    /** Panel visibility, which view it shows, and which Session owns it. */
    const PANEL = { open: false, view: 'list', sessionId: undefined, listeners: new Set() }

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

    /** The anchored tier popover: only used when the user picked the `menu` switch mode. */
    const MENU = { open: false, sessionId: undefined, rect: undefined, listeners: new Set() }

    /**
     * Patch the popover state and wake its subscribers.
     * @param patch - fields to change.
     */
    function patchMenu(patch) {
      Object.assign(MENU, patch)
      for (const listener of [...MENU.listeners]) {
        try {
          listener()
        } catch (cause) {
          console.error('[approve-all] menu listener failed:', cause)
        }
      }
    }

    /**
     * Subscribe a component to the popover state.
     * @returns the current popover state.
     */
    function useMenu() {
      const [, bump] = React.useState(0)
      React.useEffect(() => {
        const listener = () => bump((value) => value + 1)
        MENU.listeners.add(listener)
        return () => {
          MENU.listeners.delete(listener)
        }
      }, [])
      return MENU
    }

    /* ------------------------------------------------------------------ writes */

    /**
     * Select one tier for a Session and adopt the answer.
     * @param sessionId - Session key.
     * @param mode - one of the three tiers.
     */
    async function writeTier(sessionId, mode) {
      adopt(liveFor(sessionId), await hostCall({ action: 'set', sessionId, mode }))
      schedule(sessionId)
    }

    /**
     * Change one preference and re-read the Session so every surface agrees.
     * @param sessionId - Session key.
     * @param patch - `{ lifetime }` or `{ switch }`.
     */
    async function writeSettings(sessionId, patch) {
      await hostCall({ action: 'settings', ...patch })
      await read(sessionId)
      schedule(sessionId)
    }

    /* ------------------------------------------------------------------ presentation */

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
.dsh-approve-all-gear{padding:1px 6px}
.dsh-approve-all-gap{width:1px;height:12px;background:var(--dsw-alias-border-l2,#d1d5db);flex:0 0 auto}
.dsh-approve-all-backdrop{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(0,0,0,.28);pointer-events:auto}
.dsh-approve-all-panel{
  width:min(580px,100%);max-height:min(72vh,600px);display:flex;flex-direction:column;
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
.dsh-approve-all-tiers{display:flex;gap:0;margin:0 12px 4px;border:1px solid var(--dsw-alias-border-l2,#d1d5db);border-radius:8px;overflow:hidden}
.dsh-approve-all-tier{
  flex:1 1 0;padding:5px 8px;border:none;background:0 0;color:var(--dsw-alias-label-secondary,#4b5563);
  font-family:inherit;font-size:12px;line-height:18px;cursor:pointer;white-space:nowrap;
}
.dsh-approve-all-tier + .dsh-approve-all-tier{border-left:1px solid var(--dsw-alias-border-l2,#d1d5db)}
.dsh-approve-all-tier:hover{background:var(--dsw-alias-bg-layer-1,#f3f4f6)}
.dsh-approve-all-tier[data-on="true"]{background:var(--dsw-alias-brand-primary,#247bbf);color:#fff}
.dsh-approve-all-tier[data-busy="true"]{opacity:.6;cursor:progress}
.dsh-approve-all-hint{padding:0 16px 8px;color:var(--dsw-alias-label-secondary,#6b7280);font-size:12px;min-height:16px}
.dsh-approve-all-warn{color:var(--dsw-alias-state-error-primary,#c0392b)}
.dsh-approve-all-list{flex:1 1 auto;overflow-y:auto;padding:0 8px 8px;display:flex;flex-direction:column;gap:2px}
.dsh-approve-all-row{display:flex;gap:10px;padding:7px 8px;border-radius:8px;align-items:baseline}
.dsh-approve-all-row:hover{background:var(--dsw-alias-bg-layer-1,#f8f9fa)}
.dsh-approve-all-time{flex:0 0 auto;color:var(--dsw-alias-label-secondary,#8b93a1);font-variant-numeric:tabular-nums;font-size:12px}
.dsh-approve-all-tool{flex:0 0 auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:var(--dsw-alias-label-primary,#111827)}
.dsh-approve-all-why{flex:1 1 auto;color:var(--dsw-alias-label-secondary,#4b5563);min-width:0;overflow-wrap:anywhere}
.dsh-approve-all-empty{padding:18px 16px;color:var(--dsw-alias-label-secondary,#8b93a1);text-align:center}
.dsh-approve-all-section{border-top:1px solid var(--dsw-alias-border-l1,#e5e7eb);padding:8px 12px 4px}
.dsh-approve-all-section-head{display:flex;align-items:center;gap:8px;padding:0 4px 6px;color:var(--dsw-alias-label-secondary,#6b7280);font-size:12px}
.dsh-approve-all-sid{flex:0 0 auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:var(--dsw-alias-label-primary,#111827)}
.dsh-approve-all-foot{display:flex;align-items:center;gap:8px;padding:8px 16px 12px;border-top:1px solid var(--dsw-alias-border-l1,#e5e7eb);color:var(--dsw-alias-label-secondary,#8b93a1);font-size:12px}
.dsh-approve-all-btn{
  border:1px solid var(--dsw-alias-border-l2,#d1d5db);border-radius:6px;background:0 0;
  color:var(--dsw-alias-label-secondary,#4b5563);font-family:inherit;font-size:12px;line-height:18px;
  padding:2px 8px;cursor:pointer;
}
.dsh-approve-all-btn:hover{background:var(--dsw-alias-bg-layer-1,#f3f4f6);color:var(--dsw-alias-label-primary,#111827)}
.dsh-approve-all-btn:disabled{opacity:.55;cursor:default}
.dsh-approve-all-err{color:var(--dsw-alias-state-error-primary,#c0392b)}
.dsh-approve-all-fields{flex:1 1 auto;overflow-y:auto;padding:4px 0 8px}
.dsh-approve-all-field{display:flex;flex-direction:column;gap:2px;padding:6px 12px 10px}
.dsh-approve-all-field-title{padding:0 4px 6px;color:var(--dsw-alias-label-secondary,#6b7280);font-size:12px}
.dsh-approve-all-menu{
  position:fixed;z-index:1;min-width:170px;display:flex;flex-direction:column;gap:1px;padding:4px;
  border-radius:8px;background:var(--dsw-alias-bg-layer-2,#fff);border:1px solid var(--dsw-alias-border-l1,#e5e7eb);
  box-shadow:0 8px 24px rgba(0,0,0,.18);font-family:inherit;font-size:12px;
}
.dsh-approve-all-item{
  display:flex;align-items:center;gap:8px;padding:6px 8px;border:none;border-radius:6px;background:0 0;
  font-family:inherit;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#4b5563);
  text-align:left;white-space:nowrap;cursor:pointer;
}
.dsh-approve-all-item:hover{background:var(--dsw-alias-bg-layer-1,#f3f4f6);color:var(--dsw-alias-label-primary,#111827)}
.dsh-approve-all-item[data-on="true"]{color:var(--dsw-alias-brand-primary,#247bbf);font-weight:600}
.dsh-approve-all-catch{position:fixed;inset:0;padding:0;border:none;background:0 0;cursor:default}
`

    /** Inline styles that must follow runtime values rather than the stylesheet. */
    const S = {
      ringDot: {
        display: 'inline-block',
        width: '7px',
        height: '7px',
        borderRadius: '50%',
        border: '1px solid var(--dsw-alias-border-l2, #d1d5db)',
        background: 'transparent',
        flex: '0 0 auto',
        boxSizing: 'border-box',
      },
      dotOn: {
        display: 'inline-block',
        width: '7px',
        height: '7px',
        borderRadius: '50%',
        background: 'var(--dsw-alias-brand-primary, #247bbf)',
        flex: '0 0 auto',
      },
      /* A remembered grant gets a filled square: the shape survives a colorblind reading, where a
         second shade of the same dot would not. */
      squareOn: {
        display: 'inline-block',
        width: '7px',
        height: '7px',
        borderRadius: '1px',
        background: 'var(--dsw-alias-brand-primary, #247bbf)',
        flex: '0 0 auto',
      },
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
     * Format one epoch millisecond value as a wall clock time.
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
     * Format a deadline: the day is included when it is not today, so "until 09:12" on a 24-hour
     * grant cannot be misread as this morning.
     * @param at - epoch milliseconds.
     * @returns a short human string, or an empty string.
     */
    function deadlineOf(at) {
      const value = Number(at)
      if (!Number.isFinite(value)) return ''
      try {
        const then = new Date(value)
        const today = new Date()
        const sameDay = then.getFullYear() === today.getFullYear() && then.getMonth() === today.getMonth() && then.getDate() === today.getDate()
        return sameDay
          ? then.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
          : then.toLocaleString(undefined, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      } catch {
        return ''
      }
    }

    /**
     * The deadline text for one state: a clock time, or "until revoked".
     * @param state - one live snapshot.
     * @returns a non-empty string.
     */
    function untilTextOf(state) {
      if (state?.forever === true || state?.until === undefined) return translate('untilRevoked')
      const text = deadlineOf(state.until)
      return text === '' ? translate('untilRevoked') : text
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
     * The switch marker for one tier.
     * @param mode - the Session's tier.
     * @returns the node.
     */
    function markerOf(mode) {
      if (mode === MODE_PERSIST) return h('span', { style: S.squareOn, 'aria-hidden': true })
      if (mode === MODE_MEMORY) return h('span', { style: S.dotOn, 'aria-hidden': true })
      return h('span', { style: S.ringDot, 'aria-hidden': true })
    }

    /**
     * The display name of one lifetime id.
     * @param id - `12h`, `24h` or `forever`.
     * @returns a localized label.
     */
    function lifetimeLabelOf(id) {
      if (id === '12h') return translate('life12h')
      if (id === '24h') return translate('life24h')
      if (id === 'forever') return translate('lifeForever')
      return String(id)
    }

    /**
     * The remembered tier's label, which has to name the lifetime it will use.
     *
     * This is an ACTION label: picking the tier re-applies whatever the preference says right
     * now, so naming the preference is accurate even when an existing grant runs on another one.
     * @returns a localized label such as "Remember · 24 hours".
     */
    function persistLabel() {
      return translate('modePersistNamed', { life: lifetimeLabelOf(SETTINGS.lifetime) })
    }

    /**
     * The lifetime a remembered grant is actually running on.
     *
     * Absent for a grant restored from a file written before this field existed, and absent for
     * the other two tiers — in both cases there is nothing honest to name.
     * @param state - one Session's live snapshot.
     * @returns a lifetime id, or `undefined`.
     */
    function grantLifeOf(state) {
      if (state?.mode !== MODE_PERSIST) return undefined
      return typeof state.life === 'string' ? state.life : undefined
    }

    /**
     * The chip's left segment label.
     *
     * In `panel` mode the segment is a plain on/off switch, so it keeps one name. In the other
     * two modes the same click picks a tier, so the label has to say which tier is in effect —
     * a button that silently means something different in each state is worse than a longer word.
     * For the remembered tier it names the lifetime the GRANT was created with rather than the
     * current preference: the segment claims to describe the state, and a deadline the user did
     * not choose must not be shown under the preference they just changed.
     * @param mode - the Session's tier.
     * @param state - one Session's live snapshot.
     * @returns a localized label.
     */
    function chipLabelOf(mode, state) {
      if (SETTINGS.switchUi === SWITCH_PANEL) return mode === MODE_OFF ? translate('offLabel') : translate('onLabel')
      if (mode === MODE_MEMORY) return translate('modeMemory')
      if (mode === MODE_PERSIST) {
        const life = grantLifeOf(state)
        return life === undefined ? persistLabel() : translate('modePersistNamed', { life: lifetimeLabelOf(life) })
      }
      return translate('modeOff')
    }

    /**
     * One three-button chooser.
     * @param options - `{ key, label, title, selected, disabled, onPick }` rows.
     * @returns the group node.
     */
    function chooser(options) {
      return h(
        'div',
        { className: 'dsh-approve-all-tiers', role: 'group' },
        options.map((option) =>
          h(
            'button',
            {
              key: option.key,
              type: 'button',
              className: 'dsh-approve-all-tier',
              'data-on': option.selected ? 'true' : 'false',
              'data-busy': option.disabled ? 'true' : 'false',
              'aria-pressed': option.selected,
              title: option.title,
              onClick: () => option.onPick(),
            },
            option.label,
          ),
        ),
      )
    }

    /**
     * The chip in the composer tool row.
     *
     * Three hit targets: the switch, the log, and the settings. The switch's behaviour depends on
     * the `switchUi` preference — in the default `panel` mode it only ever turns the process-local
     * tier on and off, so writing a grant to disk always takes an explicit trip through the panel.
     * @param props - slot props; `sessionId` names the Session the switch belongs to.
     */
    function ApproveAllControl(props) {
      const sessionId = props.sessionId
      const { state, error } = useLive(sessionId)
      const panel = usePanel()
      const menu = useMenu()
      const settings = useSettings()
      const [busy, setBusy] = React.useState(false)
      useLocaleBump()

      if (sessionId === undefined) return null

      const mode = typeof state.mode === 'string' ? state.mode : state.enabled === true ? MODE_MEMORY : MODE_OFF
      const on = mode !== MODE_OFF
      const count = Number(state.approved ?? 0)
      const openPanel = panel.open === true && panel.sessionId === sessionId && panel.view === 'list'
      const openSettings = panel.open === true && panel.sessionId === sessionId && panel.view === 'settings'
      const openMenu = menu.open === true && menu.sessionId === sessionId

      const act = async (next) => {
        if (busy) return
        setBusy(true)
        try {
          await writeTier(sessionId, next)
        } catch (cause) {
          failWith(liveFor(sessionId), cause)
        } finally {
          setBusy(false)
          schedule(sessionId)
        }
      }

      /* The three ways to reach a tier differ only in how many clicks and which surface. */
      const onSwitch = (event) => {
        if (settings.switchUi === SWITCH_CYCLE) {
          const position = TIER_ORDER.indexOf(mode)
          return act(TIER_ORDER[(position + 1) % TIER_ORDER.length])
        }
        if (settings.switchUi === SWITCH_MENU) {
          const rect = event?.currentTarget?.getBoundingClientRect?.()
          return patchMenu({ open: !openMenu, sessionId, rect })
        }
        return act(on ? MODE_OFF : MODE_MEMORY)
      }

      const label = chipLabelOf(mode, state)
      const until = untilTextOf(state)
      const title =
        error !== undefined
          ? translate('failed', { error })
          : mode === MODE_PERSIST
            ? state.forever === true
              ? translate('titlePersistForever')
              : translate('titlePersist', { time: until })
            : on
              ? translate('titleOn')
              : translate('titleOff')
      const aria =
        mode === MODE_PERSIST
          ? state.forever === true
            ? translate('ariaPersistForever')
            : translate('ariaPersist', { time: until })
          : on
            ? translate('ariaOn')
            : translate('ariaOff')

      return h(
        React.Fragment,
        null,
        h('style', { key: 'approve-all-css' }, CSS),
        h(
          'div',
          { className: 'dsh-approve-all', 'data-on': on ? 'true' : 'false' },
          h(
            'button',
            {
              type: 'button',
              key: 'switch',
              className: 'dsh-approve-all-seg',
              'data-on': on ? 'true' : 'false',
              'data-busy': busy ? 'true' : 'false',
              'aria-pressed': on,
              'aria-haspopup': settings.switchUi === SWITCH_MENU ? 'menu' : undefined,
              'aria-expanded': settings.switchUi === SWITCH_MENU ? openMenu : undefined,
              'aria-label': aria,
              title,
              onClick: (event) => void onSwitch(event),
            },
            markerOf(mode),
            label,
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
              'aria-expanded': openPanel,
              'aria-label': translate('detailsAria', { n: count }),
              title: translate('details'),
              onClick: () => patchPanel({ open: !openPanel, view: 'list', sessionId }),
            },
            count === 0 ? translate('approvedNone') : translate('approved', { n: count }),
            h('span', { 'aria-hidden': true, style: { opacity: 0.55 } }, '▸'),
          ),
          h('span', { key: 'gap2', className: 'dsh-approve-all-gap', 'aria-hidden': true }),
          h(
            'button',
            {
              type: 'button',
              key: 'settings',
              className: 'dsh-approve-all-seg dsh-approve-all-gear',
              'data-muted': 'true',
              'aria-haspopup': 'dialog',
              'aria-expanded': openSettings,
              'aria-label': translate('settingsAria'),
              title: translate('settings'),
              onClick: () => patchPanel({ open: !openSettings, view: 'settings', sessionId }),
            },
            h('span', { 'aria-hidden': true }, '⚙'),
          ),
        ),
      )
    }

    /**
     * The detail panel: the log, the tier choice, and the settings view.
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
      const view = panel.view === 'settings' ? 'settings' : 'list'
      const { state, error } = useLive(open ? sessionId : undefined)
      const settings = useSettings()
      const [busy, setBusy] = React.useState(false)
      const [tierBusy, setTierBusy] = React.useState(false)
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
      }, [open, view])

      if (!open || sessionId === undefined) return null

      const entries = Array.isArray(state.entries) ? state.entries : []
      const persisted = Array.isArray(state.persisted) ? state.persisted : []
      const stale = Array.isArray(state.stale) ? state.stale : []
      const mode = typeof state.mode === 'string' ? state.mode : state.enabled === true ? MODE_MEMORY : MODE_OFF
      const until = untilTextOf(state)
      const lifetime = lifetimeLabelOf(settings.lifetime)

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

      const pick = async (next) => {
        if (tierBusy) return
        setTierBusy(true)
        try {
          await writeTier(sessionId, next)
        } catch (cause) {
          failWith(liveFor(sessionId), cause)
        } finally {
          setTierBusy(false)
          schedule(sessionId)
        }
      }

      const prefer = async (patch) => {
        if (tierBusy) return
        setTierBusy(true)
        try {
          await writeSettings(sessionId, patch)
          setNotice(translate('timestampOf'))
        } catch (cause) {
          failWith(liveFor(sessionId), cause)
        } finally {
          setTierBusy(false)
          schedule(sessionId)
        }
      }

      const revoke = async (target) => {
        if (tierBusy) return
        setTierBusy(true)
        try {
          await writeTier(target, MODE_OFF)
          if (target !== sessionId) await read(sessionId)
          setNotice(translate('revoked', { n: 1 }))
        } catch (cause) {
          failWith(liveFor(sessionId), cause)
          setNotice(translate('revokeFailed', { error: cause?.message ?? String(cause) }))
        } finally {
          setTierBusy(false)
          schedule(sessionId)
        }
      }

      const revokeAll = async () => {
        if (tierBusy) return
        setTierBusy(true)
        try {
          const answer = await hostCall({ action: 'forget', sessionId })
          setNotice(translate('revoked', { n: Number(answer.revoked ?? 0) }))
          await read(sessionId)
        } catch (cause) {
          failWith(liveFor(sessionId), cause)
          setNotice(translate('revokeFailed', { error: cause?.message ?? String(cause) }))
        } finally {
          setTierBusy(false)
          schedule(sessionId)
        }
      }

      /* The bulk form of re-picking the remembered tier: same semantics, applied to every
         remembered Session instead of just this one. It exists because the alternative is
         opening each Session in turn, and the list is exactly the set a user has forgotten. */
      const restampAll = async () => {
        if (tierBusy) return
        setTierBusy(true)
        try {
          const answer = await hostCall({ action: 'restamp', sessionId })
          setNotice(translate('staleDone', { n: Number(answer.restamped ?? 0) }))
          adopt(liveFor(sessionId), answer)
        } catch (cause) {
          failWith(liveFor(sessionId), cause)
        } finally {
          setTierBusy(false)
          schedule(sessionId)
        }
      }

      /* When this Session was remembered under a different lifetime, the chip and the tier button
         name the PREFERENCE ("Remember · 12 hours") while the live grant runs on something else.
         Say so in the hint, or the deadline under it looks like a lie. */
      const mismatch =
        mode === MODE_PERSIST && grantLifeOf(state) !== undefined && grantLifeOf(state) !== settings.lifetime
          ? translate('grantLifeMismatch', { have: lifetimeLabelOf(grantLifeOf(state)), want: lifetimeLabelOf(settings.lifetime) })
          : undefined

      const hint =
        mode === MODE_PERSIST
          ? state.forever === true
            ? translate('modePersistHintForever')
            : translate('modePersistHint', { time: until })
          : mode === MODE_MEMORY
            ? translate('modeMemoryHint')
            : translate('modeOffHint')

      const tierChooser = chooser([
        { key: 'tier-off', label: translate('modeOff'), title: translate('modeOffHint'), selected: mode === MODE_OFF, disabled: tierBusy, onPick: () => void pick(MODE_OFF) },
        { key: 'tier-memory', label: translate('modeMemory'), title: translate('modeMemoryHint'), selected: mode === MODE_MEMORY, disabled: tierBusy, onPick: () => void pick(MODE_MEMORY) },
        {
          key: 'tier-persist',
          label: persistLabel(),
          title: state.forever === true ? translate('modePersistHintForever') : translate('modePersistHint', { time: until }),
          selected: mode === MODE_PERSIST,
          disabled: tierBusy,
          onPick: () => void pick(MODE_PERSIST),
        },
      ])

      const rows = [...entries].reverse().map((entry, index) =>
        h(
          'div',
          { key: `${String(entry?.at ?? index)}-${index}`, className: 'dsh-approve-all-row', title: entry?.callId === undefined ? undefined : String(entry.callId) },
          h('span', { className: 'dsh-approve-all-time' }, clockOf(entry?.at)),
          h('span', { className: 'dsh-approve-all-tool' }, String(entry?.tool ?? 'tool')),
          h('span', { className: 'dsh-approve-all-why' }, whyOf(entry)),
        ),
      )

      const rememberRows = persisted.map((row, index) => {
        const target = String(row?.sessionId ?? '')
        return h(
          'div',
          { key: `${target}-${index}`, className: 'dsh-approve-all-row' },
          h('span', { className: 'dsh-approve-all-sid' }, target === sessionId ? `${target.slice(0, 8)} ·this` : target.slice(0, 8)),
          h(
            'span',
            { className: 'dsh-approve-all-why' },
            row?.forever === true ? translate('untilRevoked') : translate('rememberedUntil', { time: deadlineOf(row?.until) }),
          ),
          h(
            'button',
            { type: 'button', className: 'dsh-approve-all-btn', disabled: tierBusy, onClick: () => void revoke(target) },
            translate('revoke'),
          ),
        )
      })

      /* The settings view is the only place that changes anything durable, and it is ordered the
         way the choice is actually made: first HOW the mode is picked, then WHICH mode, then how
         long a remembered grant lasts. Everything that is not this Session's own request log
         lives here, so the log page never mixes two subjects. */
      const settingsBody = () =>
        h(
          'div',
          { className: 'dsh-approve-all-fields' },
          h(
            'div',
            { className: 'dsh-approve-all-field' },
            h('div', { className: 'dsh-approve-all-field-title' }, translate('switchTitle')),
            chooser(
              settings.switchModes.map((id) => ({
                key: `switch-${id}`,
                label: id === SWITCH_CYCLE ? translate('switchCycle') : id === SWITCH_MENU ? translate('switchMenu') : translate('switchPanel'),
                title:
                  id === SWITCH_CYCLE ? translate('switchCycleHint') : id === SWITCH_MENU ? translate('switchMenuHint') : translate('switchPanelHint'),
                selected: settings.switchUi === id,
                disabled: tierBusy,
                onPick: () => void prefer({ switch: id }),
              })),
            ),
            h(
              'div',
              { className: 'dsh-approve-all-hint' },
              settings.switchUi === SWITCH_CYCLE
                ? translate('switchCycleHint')
                : settings.switchUi === SWITCH_MENU
                  ? translate('switchMenuHint')
                  : translate('switchPanelHint'),
            ),
          ),
          h(
            'div',
            { className: 'dsh-approve-all-field' },
            h('div', { className: 'dsh-approve-all-field-title' }, translate('modeTitle')),
            tierChooser,
            h('div', { className: 'dsh-approve-all-hint' }, hint),
            mismatch === undefined ? null : h('div', { className: 'dsh-approve-all-hint dsh-approve-all-warn' }, mismatch),
            h('div', { className: 'dsh-approve-all-hint' }, translate('modeHint')),
          ),
          h(
            'div',
            { className: 'dsh-approve-all-field' },
            h('div', { className: 'dsh-approve-all-field-title' }, translate('lifeTitle')),
            chooser(
              settings.lifetimes.map((row) => ({
                key: `life-${row.id}`,
                label: lifetimeLabelOf(row.id),
                title:
                  row.id === '12h' ? translate('life12hHint') : row.id === '24h' ? translate('life24hHint') : translate('lifeForeverHint'),
                selected: settings.lifetime === row.id,
                disabled: tierBusy,
                onPick: () => void prefer({ lifetime: row.id }),
              })),
            ),
            h('div', { className: 'dsh-approve-all-hint' }, translate('lifeHint')),
          ),
          /* Only ever present when some remembered grant was created under a different lifetime.
             Rendered here rather than in the log because this is the view that changed the
             preference, so it is also the view that owes the user the consequence. */
          stale.length === 0
            ? null
            : h(
                'div',
                { className: 'dsh-approve-all-field' },
                h('div', { className: 'dsh-approve-all-field-title' }, translate('staleTitle')),
                h('div', { className: 'dsh-approve-all-hint' }, translate('staleBody', { n: stale.length })),
                h(
                  'button',
                  { type: 'button', className: 'dsh-approve-all-btn', disabled: tierBusy, onClick: () => void restampAll() },
                  translate('staleApply', { life: lifetime }),
                ),
              ),
          /* Revoking a grant means reaching a Session one may not remember opening, so the list
             belongs next to the lifetime that created those grants. */
          h(
            'div',
            { className: 'dsh-approve-all-section' },
            h(
              'div',
              { className: 'dsh-approve-all-section-head' },
              h('span', null, translate('rememberedTitle')),
              h('span', { className: 'dsh-approve-all-spacer' }),
              h(
                'button',
                { type: 'button', className: 'dsh-approve-all-btn', disabled: tierBusy || persisted.length === 0, onClick: () => void revokeAll() },
                translate('revokeAll'),
              ),
            ),
            persisted.length === 0 ? h('div', { className: 'dsh-approve-all-empty' }, translate('rememberedEmpty')) : rememberRows,
          ),
        )

      /* The log page answers exactly one question: what has been auto-approved in THIS Session.
         The mode is reported by the chip, so repeating the chooser here would mix a per-Session
         setting with a history list in the same column. */
      const listBody = () =>
        h(
          React.Fragment,
          null,
          h(
            'div',
            { className: 'dsh-approve-all-list' },
            rows.length === 0 ? h('div', { className: 'dsh-approve-all-empty' }, translate('empty')) : rows,
          ),
        )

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
            'aria-label': view === 'settings' ? translate('settingsTitle') : translate('panelTitle'),
            tabIndex: -1,
          },
          h(
            'div',
            { className: 'dsh-approve-all-head' },
            h('span', { className: 'dsh-approve-all-title' }, view === 'settings' ? translate('settingsTitle') : translate('panelTitle')),
            h(
              'span',
              { className: 'dsh-approve-all-sub' },
              view === 'settings' ? translate('settingsSub') : translate('panelCount', { n: entries.length }),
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
            /* One button, two directions: each view offers the other by name, so neither view is
               a dead end and the header never carries a control that does nothing. */
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-approve-all-btn',
                onClick: () => patchPanel({ view: view === 'settings' ? 'list' : 'settings' }),
              },
              view === 'settings' ? translate('panelTitle') : translate('settings'),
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
          view === 'settings' ? settingsBody() : listBody(),
          /* The settings view carries no footer line of its own: the two notes that used to sit
             here (where the file lives, and that a "this run" log never reaches it) repeated what
             the mode and lifetime sections already say. Only an error or a notice brings the
             footer back, so an empty bordered strip never shows. */
          view === 'settings' && error === undefined && notice === undefined
            ? null
            : h(
                'div',
                { className: 'dsh-approve-all-foot' },
                view === 'settings'
                  ? null
                  : h(
                      'button',
                      { type: 'button', className: 'dsh-approve-all-btn', disabled: busy, onClick: () => void clear() },
                      translate('clear'),
                    ),
                error === undefined ? null : h('span', { className: 'dsh-approve-all-err' }, translate('failed', { error })),
                notice === undefined ? null : h('span', null, notice),
                view === 'settings' ? null : h('span', { className: 'dsh-approve-all-spacer' }),
                view === 'settings'
                  ? null
                  : h(
                      'span',
                      null,
                      mode === MODE_PERSIST
                        ? state.forever === true
                          ? translate('footerPersistForever')
                          : translate('footerPersist', { time: until })
                        : translate('footerMemory'),
                    ),
              ),
        ),
      )
    }

    /**
     * The anchored tier popover used by the `menu` switch mode.
     *
     * It lives in the overlay layer rather than inside the composer because the composer is a
     * containing block for fixed descendants: a popover rendered there would be clipped by the
     * input row. The anchor rectangle is captured from the click, so the popover opens against
     * the segment the user actually pressed.
     * @param props - slot props; unused.
     */
    function ApproveAllMenu(props) {
      void props
      const menu = useMenu()
      const sessionId = menu.sessionId
      const { state } = useLive(menu.open ? sessionId : undefined)
      const [busy, setBusy] = React.useState(false)
      useLocaleBump()

      React.useEffect(() => {
        if (!menu.open) return undefined
        const onKey = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            patchMenu({ open: false })
          }
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
      }, [menu.open])

      if (!menu.open || sessionId === undefined) return null

      const mode = typeof state.mode === 'string' ? state.mode : state.enabled === true ? MODE_MEMORY : MODE_OFF
      const rect = menu.rect
      const style =
        rect === undefined || rect === null
          ? { left: '50%', top: '50%', transform: 'translate(-50%,-50%)' }
          : {
              left: `${Math.round(rect.left)}px`,
              /* Open upwards: the chip sits at the bottom of the window, so a downward popover
                 would fall off screen. */
              bottom: `${Math.round((typeof window !== 'undefined' ? window.innerHeight : 0) - rect.top + 6)}px`,
            }

      const pick = async (next) => {
        if (busy) return
        setBusy(true)
        try {
          await writeTier(sessionId, next)
          patchMenu({ open: false })
        } catch (cause) {
          failWith(liveFor(sessionId), cause)
        } finally {
          setBusy(false)
        }
      }

      const items = [
        { key: 'menu-off', mode: MODE_OFF, label: translate('modeOff'), title: translate('modeOffHint') },
        { key: 'menu-memory', mode: MODE_MEMORY, label: translate('modeMemory'), title: translate('modeMemoryHint') },
        { key: 'menu-persist', mode: MODE_PERSIST, label: persistLabel(), title: state.forever === true ? translate('modePersistHintForever') : translate('modePersistHint', { time: untilTextOf(state) }) },
      ]

      return h(
        React.Fragment,
        null,
        h('button', { type: 'button', className: 'dsh-approve-all-catch', 'aria-label': translate('close'), onClick: () => patchMenu({ open: false }) }),
        h(
          'div',
          { className: 'dsh-approve-all-menu', role: 'menu', style },
          items.map((item) =>
            h(
              'button',
              {
                key: item.key,
                type: 'button',
                role: 'menuitemradio',
                'aria-checked': mode === item.mode,
                className: 'dsh-approve-all-item',
                'data-on': mode === item.mode ? 'true' : 'false',
                'data-busy': busy ? 'true' : 'false',
                title: item.title,
                onClick: () => void pick(item.mode),
              },
              markerOf(item.mode),
              item.label,
            ),
          ),
        ),
      )
    }

    /**
     * Client plugin body: follow the locale, register the chip, the panel and the popover.
     * @param ctx - client root context.
     */
    function apply(ctx) {
      ctx.effect(() => setupLocale(ctx, () => {
        notifyLocale()
        notifySettings()
      }), 'approve-all: locale')
      ctx.slots.inject('conversation.input.left', () =>
        ctx.slots.register({ name: 'conversation.input.left', id: 'approve-all', order: 20 }, (props) => h(ApproveAllControl, props)),
      )
      ctx.slots.inject('shell.overlay', () =>
        ctx.slots.register({ name: 'shell.overlay', id: 'approve-all.menu', order: 74 }, (props) => h(ApproveAllMenu, props)),
      )
      ctx.slots.inject('shell.overlay', () =>
        ctx.slots.register({ name: 'shell.overlay', id: 'approve-all.panel', order: 75 }, (props) => h(ApproveAllPanel, props)),
      )
    }

    return { apply, inject }
  },
})
