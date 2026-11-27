<h1 align="center">dsh-approve-all</h1>

<p align="center">
  <a href="README.md"><img alt="中文" src="https://img.shields.io/badge/%E4%B8%AD%E6%96%87-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-d73a49?style=for-the-badge"></a>
  <a href="README.en.md"><img alt="English" src="https://img.shields.io/badge/English-English-0366d6?style=for-the-badge"></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-approve-all"><img alt="npm" src="https://img.shields.io/npm/v/dsh-approve-all.svg"></a>
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
</p>

> A per-Session "approve all" switch for DeepSeek Harness. While it is on, approval requests in that Session are answered instead of waiting for a click.

Approvals are what break long tasks: a `write`, a network call, a sandbox escalation, each one stops and waits. When you are watching, that is a safety valve. When you are not, it is an interruption. This plugin turns "I trust this Session" into a switch — and keeps that trust **scoped, time-boxed and revocable**.

```
composer toolbar: [● Approve all] [12 approved ▸] [⚙]
```

## Install

```sh
dsh plugin --profile <your-profile-name> add dsh-approve-all
```

Or open **Plugins → Add plugin** and enter the package name `dsh-approve-all`.

After installing, **fully quit DSH and start it again**: the Host half and the page half load by different mechanisms, and a page refresh only replaces the page half.

Requires DSH `>=0.2.0-rc.2 <0.3.0-0` (tested on 0.2.2-rc.5).

## Three tiers

| Tier | Scope | Writes to disk | Expires |
|---|---|---|---|
| Off | nothing is auto-approved; every request asks | no | — |
| This run | this Session, this process | no | when the application closes |
| Remember | this Session, across restarts | `grants.json` | at the deadline, or when revoked |

The three tiers sit on three different persistence layers; they are not three labels on one switch.

"Remember" comes in three lifetimes: **12 hours / 24 hours / forever (until revoked)**, default 24 hours.

The chip's marker distinguishes the tiers by **shape**, not only colour: hollow ring = off, filled dot = this run, filled square = remember.

**"Remember" is per Session**: returning to that Session leaves it exempt, while a new Session asks as usual. It is not a global default — that is a much larger decision, and one click should not make it for you.

## Three buttons

| Segment | What a click does |
|---|---|
| `● Approve all` | toggles the switch; the exact behaviour depends on the **switch style**, below |
| `N approved ▸` | opens the detail panel: what this Session actually let through |
| `⚙` | opens the settings |

Three separate buttons: "cut the power", "show me what it did", "change the rules". One hit target cannot serve all three without hiding the count or forcing you to cut the switch first.

## Settings

Settings are **global** and apply to every Session. There are two.

### 1. How long a remembered Session stays exempt

12 hours / 24 hours / forever (until revoked), default 24 hours.

The deadline is fixed **when the grant is created**. Changing this setting later leaves an existing grant with the lifetime it was created with — neither silently extended nor silently shortened. To apply a new lifetime, pick "Remember" again.

"Forever" has no automatic expiry, only manual revocation. That is why the bottom of the panel lists every Session still exempt, with per-row revoke and revoke-all. The list is the required companion: without it, the only way to revoke would be to open the Session in question — exactly the one a user may have forgotten.

### 2. How to pick a tier

| Style | What a left-segment click does | Cost |
|---|---|---|
| Panel top (default) | only moves between off ↔ this run | writing to disk always takes a trip through the panel; a stray click can never persist a grant |
| Click cycle | off → this run → remember → off | remembering is one click away |
| Click menu | opens a small three-item menu, anchored upwards (the chip sits at the window's bottom edge) | two clicks, but all three tiers are visible at once |

In the cycle and menu styles the left segment's text **is** the current tier (`Off` / `This run` / `Remember · 24 hours`). A button that silently means something different in each state is worse than a longer word.

In the default style the label stays `Approve all` — the state is read from the marker shape and the tooltip. And if the current tier is "remember", one click turns it **off** rather than quietly degrading it to this-run: a silent downgrade makes "is it still remembered?" impossible to answer.

## The detail panel

- Lists every request this Session auto-approved: time, tool name, reason (shown in the active interface language when the request carried a `displayReason`).
- Each Session keeps at most 60 entries; the oldest are dropped.
- "Clear the log" clears **the log and the count only — never the tier**.
- The "Remembered Sessions" section at the bottom shows the deadline or "until revoked", with per-row revoke and revoke-all.

**The log follows the tier**: an in-memory grant keeps its approval log in memory too; only "remember" writes records to disk. A temporary grant that should not leave a trace does not leave a diary on disk either.

## What it can and cannot unblock

| Case | While the switch is on |
|---|---|
| Sandbox escalation approval (`sandbox_permissions`) | auto-approved |
| Experimental Auto review's **rejection** escalated to approval (`ask` policy) | auto-approved |
| Auto review **failure** (`AUTO_REVIEW_FAILED`: malformed output shape / timeout / 413) | **no effect**: it fails before the approval step exists |
| The Session's approval policy is `never` | **no effect**: `never` is decided before the approval event is dispatched |
| Subagent Sessions | **no effect**: subagents are always `never` |

The third row deserves its own sentence: an Auto review failure is not a rejection — **the review itself could not run**. It never reaches the approval step, so this switch cannot rescue it. When a long task stalls, first work out whether it is "waiting for approval" or "the review failed"; the two have different fixes.

## Security boundary

Turning the switch on means **that Session can write outside the workspace without asking**, and can do everything else the sandbox allows. It does not widen the sandbox; it changes whether you are asked.

- Grants are **per Session** and do not spread to other Sessions.
- They expire (24 hours by default) and can be revoked at any time, from a list that does not require opening the Session.
- Only "remember" persists; the first two tiers disappear with the process.
- Every auto-approval is logged: what was let through, when, and by which tool.

## Configuration

Settings are edited in the UI and stored in `grants.json`. The profile's `config` only seeds the **first run**, when that file does not exist yet:

```yaml
- id: approve-all
  name: 'dsh-approve-all'
  config:
    defaultLifetime: 24h    # 12h | 24h | forever
    defaultSwitch: panel    # panel | cycle | menu
```

Values already in `grants.json` win. Config never overrides a user's choice — otherwise one profile edit could quietly rewrite a pile of live grants.

## Data file

`<DSH_HOME>/approve-all/grants.json`, written as a sibling temp file and then renamed (atomic on Windows too, so a reader never sees half a file).

```json
{
  "version": 2,
  "settings": { "lifetime": "24h", "switchUi": "panel" },
  "grants": {
    "<sessionId>": {
      "mode": "persist",
      "since": 1733000000000,
      "until": null,
      "approved": 3,
      "entries": [
        { "at": 1733000100000, "tool": "write", "display": { "en": "Write outside the workspace", "zh": "写工作区之外" } }
      ]
    }
  }
}
```

`until: null` means "until revoked". Version 1 files (no `settings`, numeric `until`) still load.

## Development

A code change takes effect differently in each half:

| Half that changed | How it takes effect |
|---|---|
| Host (`index.js` / `store.js` / `disk.js` / `channel.js`) | profile recomposition |
| Page (`client.js`) | page refresh |

This machine's `hmr` row is `root: []` (no source root is watched), so editing files hot-reloads neither half.

When the Host is the older half, the page does not fake normal: it sees the lower protocol number and says "the Host half is still an older build, restart" instead of rendering what looks like a healthy empty list.

## Uninstall

Disable or remove `dsh-approve-all` on the Plugins page. The in-memory tier disappears with the process; the "remember" tier leaves records in `<DSH_HOME>/approve-all/grants.json` — use "Revoke all" first, or just delete the file.

## License

MIT
