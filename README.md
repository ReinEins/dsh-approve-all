# dsh全部同意 · dsh-approve-all

> DeepSeek Harness 插件：给单个会话加「全部同意」开关，开启后该会话的审批请求自动放行。

[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## 安装

```sh
dsh plugin --profile <你的 profile 名> add dsh-approve-all
```

或在 Web UI 的 **插件 → 添加插件** 里输入包名 `dsh-approve-all`，装好后重启 DSH。

从源码装：

```sh
git clone https://github.com/ReinEins/dsh-approve-all.git
dsh plugin --profile <你的 profile 名> add /绝对路径/dsh-approve-all
```

## 用法

给**单个会话**加一个「全部同意」开关：开着的时候，这个会话里凡是需要审批的动作都不再弹卡片，直接按 `allowed-once` 放行。

- 开关在**输入框工具行左侧**（`conversation.input.left`），是**两段**的：
  - 左段 `● 全部同意` → 切换开关本身（`aria-pressed` 反映状态；开时圆点变品牌色、底色变浅层）。
  - 右段 `已通过 N ▸` → 打开明细面板（`shell.overlay`，Esc / 点背景关闭），列出每条被自动放行的请求：时间、工具名、原因（`displayReason` 优先取当前语言，其次 `reason`）。
- 明细里还有「清空记录」。清空**只清记录，不动开关**。
- N 与记录都保留在关掉开关之后（再打开继续累加）；应用重启后归零。每条会话最多留 60 条（超出丢最旧的）。
- 状态只在内存里，**应用关掉就回到关闭**；也不会写进会话日志。
- 只影响**当前会话**；子代理会话的审批策略固定为 `never`，本插件管不到。

## 改了代码之后为什么必须重启

宿主侧和浏览器侧由两套完全不同的机制装载：

| 半边 | 怎么更新 |
|---|---|
| 浏览器侧（`client.js`） | 刷新页面 |
| 宿主侧（`index.js` / `store.js` / `channel.js`） | profile 重新组合才换代码 |

base bundle 里的 `hmr` 行是 `config: { root: [] }`——**不监听任何模块源码目录**，只在 profile 配置变化时才重组。所以改 `E:\DSH\workspace\实验\dsh-approve-all\*.js` 不会让宿主侧换代码，刷新页面只会换掉页面那一半，结果就是「开关显示已通过 20、面板却是 0 条」这种一半新一半旧的状态。

为此通道多了 `PROTOCOL` 版本号：宿主侧版本低于页面期望时，页面直接报「宿主侧还是旧版本，请重启」，而不是显示一个看起来正常的空列表。

## 它为什么只能放在输入框

自带审批卡片 `conversation.approval.card` 是 Client 侧注册的 **factory**（registrant `WC`），不是 slot，所以插件无法往卡片内部插按钮（除非整体替换自带 UI）。`conversation.input.left` 是同一会话里始终可见、且 `replaceRisk: none` 的最近座位。

## 它拦得住什么、拦不住什么

| 情况 | 开着「全部同意」时 |
|---|---|
| 沙箱提权审批（`sandbox_permissions`） | 自动 `allowed-once` |
| 实验性 Auto review 的**拒绝**转入审批（`ask` 策略） | 自动 `allowed-once` |
| Auto review 的**失败**（`AUTO_REVIEW_FAILED`，形状不合/超时/413） | **管不到**：它在进入审批之前就失败了，工具 body 从不执行 |
| 会话审批策略为 `never` | **管不到**：`dsh-user-approval` 在派发任何 answerer 之前就把 `never` 判成 `rejected` |
| 子代理（in-process）会话 | **管不到**：子代理固定 `never` |

## 实现

- `index.js`：一个 `approval/request` waterfall 监听（`prepend: true`）。命中开关返回 `'allowed-once'` 并把 `toolName` / `callId` / `reason` / `displayReason`（只留 en、zh）记进日志，否则 `next()` 交还给自带应答者。
- `channel.js`：`/api/approve-all` 的 Fetch 路由（`connection.fetch.register`），接受 `state` / `set` / `clear` 三个 action，走 Connection 的 Host/Origin + 登录态校验；不用会话命令，免得每次轮询往聊天里写 `command/run`。
- `store.js`：进程内的 `Map<sessionId, {enabled, since, approved, lastAt, entries[]}>`，`entries` 上限 `MAX_ENTRIES = 60`。
- `client.js`：输入框工具行的两段控件 + `shell.overlay` 里的明细面板。两处共用一个每会话单定时器的轮询（开关开着 1.5 秒、关着 6 秒；面板打开时强制 1.5 秒）。

## 卸载

插件页禁用或移除 `dsh-approve-all` 即可；内存里的开关随进程消失。