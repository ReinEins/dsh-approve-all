<h1 align="center">dsh全部同意 · dsh-approve-all</h1>

<p align="center">
  <a href="#zh"><img alt="中文" src="https://img.shields.io/badge/%E4%B8%AD%E6%96%87-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-d73a49?style=for-the-badge"></a>
  <a href="#en"><img alt="English" src="https://img.shields.io/badge/English-English-0366d6?style=for-the-badge"></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-approve-all"><img alt="npm" src="https://img.shields.io/npm/v/dsh-approve-all.svg"></a>
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
</p>

---

<a id="zh"></a>

## 中文

> DeepSeek Harness 插件：给单个会话加「全部同意」开关，开启后该会话的审批请求自动放行。

### 安装

**方式一：从 npm 安装（推荐）**

```sh
dsh plugin --profile <你的 profile 名> add dsh-approve-all
```

这会装上 npm 上的最新版 `dsh-approve-all`。装好后重启 DSH 生效。

**方式二：Web UI**

打开 **插件 → 添加插件**，输入包名 `dsh-approve-all`，安装后重启 DSH。

**方式三：指定版本**

```sh
dsh plugin --profile <你的 profile 名> add dsh-approve-all@0.3.0
```

### 用法

给**单个会话**加一个「全部同意」开关：开着的时候，这个会话里凡是需要审批的动作都不再弹卡片，直接按 `allowed-once` 放行。

- 开关在**输入框工具行左侧**，是**两段**的：
  - 左段 `● 全部同意` → 切换开关本身（反映状态；开时圆点变品牌色、底色变浅层）。
  - 右段 `已通过 N ▸` → 打开明细面板（Esc / 点背景关闭），列出每条被自动放行的请求：时间、工具名、原因。
- 明细里还有「清空记录」。清空**只清记录，不动开关**。
- N 与记录都保留在关掉开关之后（再打开继续累加）；应用重启后归零。每条会话最多留 60 条（超出丢最旧的）。
- 状态只在内存里，**应用关掉就回到关闭**；也不会写进会话日志。
- 只影响**当前会话**。

### 不同情况下的效果

| 情况 | 开着「全部同意」时 |
|---|---|
| 沙箱提权审批（`sandbox_permissions`） | 自动同意 |
| 实验性 Auto review 的**拒绝**转入审批（`ask` 策略） | 自动同意 |
| Auto review 的**失败**（`AUTO_REVIEW_FAILED`，形状不合/超时/413） | **无效**：它在进入审批之前就失败了 |
| 会话审批策略为 `never` | **无效** |
| 子代理会话 | **无效**：子代理固定 `never` |

### 卸载

插件页禁用或移除 `dsh-approve-all` 即可；内存里的开关随进程消失。

---

<a id="en"></a>

## English

> A DeepSeek Harness plugin that adds an "approve all" switch to a single Session: while it is on, every approval request in that Session is answered automatically.

### Installation

**Option 1: install from npm (recommended)**

```sh
dsh plugin --profile <your-profile-name> add dsh-approve-all
```

This installs the latest `dsh-approve-all` from npm. Restart DSH afterwards for it to take effect.

**Option 2: Web UI**

Open **Plugins → Add plugin**, enter the package name `dsh-approve-all`, install, then restart DSH.

**Option 3: pin a version**

```sh
dsh plugin --profile <your-profile-name> add dsh-approve-all@0.3.0
```

### Usage

Adds an "approve all" switch to **one Session**: while it is on, any action in that Session that would otherwise prompt for approval no longer shows a card — it is answered `allowed-once` straight away.

- The switch sits on the **left of the conversation input toolbar** and has **two segments**:
  - Left segment `● 全部同意` (`● Approve All`) — toggles the switch itself (shows the state; when on, the dot turns brand-colored and the background deepens to a lighter layer).
  - Right segment `已通过 N ▸` (`N approved ▸`) — opens the detail panel (close with Esc or by clicking the backdrop), listing every auto-approved request: time, tool name, reason.
- The detail panel also has "Clear records". Clearing **only clears the records; it does not touch the switch**.
- N and the records both survive turning the switch off (turn it back on and the count keeps accumulating); they reset when the application restarts. Each Session keeps at most 60 entries (the oldest are dropped).
- The state lives in memory only: **closing the application returns the switch to off**, and nothing is written to the Session log.
- It only affects the **current Session**.

### Behavior in different cases

| Case | While "Approve All" is on |
|---|---|
| Sandbox escalation approval (`sandbox_permissions`) | Auto-approved |
| Experimental Auto review's **rejection** escalated to approval (`ask` policy) | Auto-approved |
| Auto review **failure** (`AUTO_REVIEW_FAILED`: malformed shape / timeout / 413) | **No effect**: it fails before it ever reaches the approval step |
| The Session's approval policy is `never` | **No effect** |
| Subagent Sessions | **No effect**: subagents are always `never` |

### Uninstall

Disable or remove `dsh-approve-all` on the Plugins page; the in-memory switch disappears with the process.
