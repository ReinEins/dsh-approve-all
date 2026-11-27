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

- 开关在**输入框工具行左侧**，是**两段**的：
  - 左段 `● 全部同意` → 切换开关本身（反映状态；开时圆点变品牌色、底色变浅层）。
  - 右段 `已通过 N ▸` → 打开明细面板（Esc / 点背景关闭），列出每条被自动放行的请求：时间、工具名、原因。
- 明细里还有「清空记录」。清空**只清记录，不动开关**。
- N 与记录都保留在关掉开关之后（再打开继续累加）；应用重启后归零。每条会话最多留 60 条（超出丢最旧的）。
- 状态只在内存里，**应用关掉就回到关闭**；也不会写进会话日志。
- 只影响**当前会话**。

## 它拦得住什么、拦不住什么

| 情况 | 开着「全部同意」时 |
|---|---|
| 沙箱提权审批（`sandbox_permissions`） | 自动 `allowed-once` |
| 实验性 Auto review 的**拒绝**转入审批（`ask` 策略） | 自动 `allowed-once` |
| Auto review 的**失败**（`AUTO_REVIEW_FAILED`，形状不合/超时/413） | **管不到**：它在进入审批之前就失败了，工具 body 从不执行 |
| 会话审批策略为 `never` | **管不到**：`dsh-user-approval` 在派发任何 answerer 之前就把 `never` 判成 `rejected` |
| 子代理（in-process）会话 | **管不到**：子代理固定 `never` |

## 卸载

插件页禁用或移除 `dsh-approve-all` 即可；内存里的开关随进程消失。
