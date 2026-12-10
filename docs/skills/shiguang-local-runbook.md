---
name: shiguang-local-runbook
description: 拾光（drinking-time）本地 3000 开发与验证的总入口：主仓启动命令、功能账本与会话看板协议、证据与付费授权规则、常用命令与已知坑。
whenToUse: 在这个项目里开工前先加载本 skill：要在本地 3000 改/验证功能、不知道服务怎么起、要看功能账本约束、要确认汇报口径或付费授权规则时。
---

# 拾光本地开发总入口

配套 skill：`video-edit-router`（剪辑意图分发）、`frame-region-edit`（停留帧改局部）、`emotion-rhythm-context`（情绪节奏＋渲染前信息包）、`shot-sound-order`（配乐配音）、`edit-*`、`add-shot-and-media`、`verify-frontend-local`（前端实测）。

## 1. 环境

- 源码工作树 `d`：`/Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-render`（分支 `fix/story-memory-image-render-1130`）。**只改代码，不在 worktree 里起服务、不往它的 `.webdev` 写业务数据**。
- 运行目录 `m`：`/Users/yuandai/Documents/New project/drinking-time-local`，用它的 `.env` 与 `.webdev` 作品数据。
- 启动 3000（在 `m` 里执行，`<d>` 换成上面的绝对路径）：

```bash
cd "/Users/yuandai/Documents/New project/drinking-time-local"
PORT=3000 NODE_ENV=development LOCAL_COMPUTE_UNLIMITED=true \
  TSX_TSCONFIG_PATH='<d>/tsconfig.json' \
  node --env-file=.env --import tsx --watch '<d>/server/_core/index.ts'
```

- `TSX_TSCONFIG_PATH` 不能漏，否则解析到主仓旧的 `@shared`。
- 服务可能中途掉线：先 `curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/`，不是 200 就按上面命令重启（起在后台，等约 15–20 秒再探测）。
- 本机开发 `DISABLE_AUTH=true`，可直接用 tRPC 只读回读：`/api/trpc/<router>?input={"json":{...}}`（批量加 `batch=1`，`chapters.list` 这类用它）。**不要打印 `.env` 或作品原文**，核对时只打印计数、帧号、金额等。

## 2. 开工 / 收工协议

1. **改前**：`pnpm feature:context <关键词>` 或 `pnpm feature:context --id <功能ID>`，读状态、不变量、已知缺口。可能削弱已登记功能时**停下来列影响，等用户批准**。
2. **登记**：在 `docs/handoff/SESSION-BOARD.md` 顶部加一行写明分支/工作树、要动的文件、范围；只在需要时改，不整体重排。
3. **测试**：先写会失败的测试，再改代码（红→绿）。
4. **收工**：`pnpm check`、定向 `pnpm vitest run <文件...>`、`pnpm feature:validate`，更新 `docs/features/feature-ledger.json`（修 bug 追加到所属功能卡的 `history`，不新开噪音卡）。
5. 未经明确要求**不提交、不合并、不部署**；不看板销号前保留登记行。

## 3. 证据与付费口径

- 汇报分三项写，不合并：**接口读回一致 / 前端可见 / 最终请求文本里出现**。
- 金额与"能跑"都必须有证据：报价数字、帧号、截图路径、测试名。没抓到最终请求文本前，不说"已接通"。
- **付费动作**：写出请求内容与金额，等用户对**这一单**明确说"确认"；以前对图片/视频/声音的批准都不算数。验证优先用测试替身或模拟供应商（返回真实 WAV/占位图），不把假素材写进真实作品。
- 前端验证自己做（见 `verify-frontend-local`），不让用户点、刷新、截图。

## 4. 常用命令

- 路由入参：`grep -n "<procedure>:" -A 25 server/routers/<file>.ts`
- 定向测试：`pnpm vitest run server/services/<x>.test.ts client/src/features/<y>.test.tsx`
- 只读回读（作品数据不进日志）：用 node 脚本 fetch `/api/trpc/...`，只打印计数/帧号/金额。
- 前端实测：另开 Chrome（headless + `--remote-debugging-port=<空闲端口>` + 临时 `--user-data-dir`），Node 内置 WebSocket 走 CDP；命令序列与陷阱见 `verify-frontend-local`。

## 5. 已知坑（本会话实测）

1. **工作树是多个会话共享的**：`EditingStudioPage.tsx`、`StoryboardEditRow.tsx` 等有别的会话未提交改动；只动自己范围，别回滚别人的。它们的既有失败测试（creationEditor 里 9 项）不是你的锅。
2. **视频页有两个表面**：版本选择器停在「分镜版 · 全片工作稿」时是**投影**（`EditingNleWorkspace` 的 edition 分支把 `activeStoryId/materialState` 置空），许多依赖故事绑定的功能在投影下拿不到数据；「当前剪辑」才走真实故事。详见 `frame-region-edit`。
3. **本地分割模型未部署**：`m/.webdev/models` 下没有 clipseg/sam2，四类范围识别在这台机器上跑不起来。详见 `frame-region-edit`。
4. 3000 服务不是常驻进程：跨轮次后先探测再干活。
