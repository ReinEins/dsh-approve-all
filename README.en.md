<h1 align="center">dsh-approve-all</h1>

[中文](README.md) · [English](README.en.md)

[![npm](https://img.shields.io/npm/v/dsh-approve-all.svg)](https://www.npmjs.com/package/dsh-approve-all)
[![npm 0.3.1](https://img.shields.io/badge/npm-0.3.1-cb3837.svg)](https://www.npmjs.com/package/dsh-approve-all/v/0.3.1)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> A per-Session "approve all" switch for DeepSeek Harness. While it is on, approval requests in that Session are auto-approved.

0.3 is the earlier, simpler generation, kept for people who do not want to configure anything. Later versions add a few optional settings.

### Install

Open **Plugins → Add plugin**, enter the package name `dsh-approve-all`, and restart DSH afterwards.

## Three tiers

| Tier | Scope | Writes to disk | Expires |
|---|---|---|---|
| Off | nothing is auto-approved; every request asks | no | — |
| This run | this Session, this process | no | when the application closes |
| Remember | this Session, across restarts | `grants.json` | at the deadline, or when revoked |

"Remember" comes in three lifetimes: **12 hours / 24 hours / forever (until revoked)**, default 24 hours.

The chip's marker distinguishes the tiers by **shape**: hollow ring = off, filled dot = this run, filled square = remember.

## Three buttons

| Segment | What a click does |
|---|---|
| `● Approve all` | toggles the switch; the exact behaviour depends on the **switch style**, below |
| `N approved ▸` | opens the detail panel: what this Session actually let through |
| `⚙` | opens the settings |

## Settings

Settings are **global** and apply to every Session. There are two.

### 1. How long a remembered Session stays exempt

12 hours / 24 hours / forever (until revoked), default 24 hours.

The deadline is fixed **when the grant is created**. Changing this setting later leaves existing grants with the lifetime they were created with. To change it, pick "Remember" again for that Session, or use "Move all to …" while changing the lifetime.

"Forever" has no automatic expiry, only manual revocation. That is why the bottom of the panel lists every Session still exempt, with per-row revoke and revoke-all.

### 2. How to pick a tier

| Style | What a left-segment click does |
|---|---|
| Panel top (default) | only moves between off ↔ this run |
| Click cycle | off → this run → remember → off |
| Click menu | opens a small three-item menu |

In the cycle and menu styles the left segment's text **is** the current tier (`Off` / `This run` / `Remember · 24 hours`).

In the default style the label stays `Approve all` — the state is read from the marker shape and the tooltip. If the current tier is "remember", one click turns it **off**.

## The detail panel

- Lists every request this Session auto-approved: time, tool name, reason (shown in the active interface language when the request carried a `displayReason`).
- Each Session keeps at most 60 entries; the oldest are dropped.
- "Clear the log" clears the log and the count only.
- The "Remembered Sessions" section at the bottom shows the deadline or "until revoked", with per-row revoke and revoke-all.

**The log follows the tier**: an in-memory grant keeps its approval log in memory too; only "remember" writes records to disk.

## What it can and cannot unblock

| Case | While the switch is on |
|---|---|
| Sandbox escalation approval (`sandbox_permissions`) | auto-approved |
| Experimental Auto review's **rejection** escalated to approval (`ask` policy) | auto-approved |
| Auto review **failure** (`AUTO_REVIEW_FAILED`: malformed output shape / timeout / 413) | **no effect**: it fails before the approval step exists |
| The Session's approval policy is `never` | **no effect** |
| Subagent Sessions | **no effect**: subagents are always `never` |

## Uninstall

Disable or remove `dsh-approve-all` on the Plugins page. The in-memory tier disappears with the process; the "remember" tier leaves records in `<DSH_HOME>/approve-all/grants.json` — use "Revoke all" first, or just delete the file.

## License

MIT
