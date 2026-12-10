# 交接：把旧 render 分支的全部功能接回当前 main（2026-12-10，中途停下）

## 一句话状态
合并做到一半停下：**冲突已全部解决、tsc 曾为 0，但合并还没提交（仍在 `git merge --no-commit` 状态），server/shared 测试、浏览器实测、提交都没做完。**

## 位置
- 工作树：`/Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-render`
- 分支：`feat/render-report-1210`，从 `fix/video-edit-context-menu-1210` @ `30ce7a35` 开出
- 正在合并：`backup/render-pre-rebase-1210`（@ `1adca5ba`，即旧 render WIP），基线 `af452181`
- 合并方式：`git merge --no-commit --no-ff`，**MERGE_HEAD 仍在，未 commit**。`git status` 里原冲突文件仍显示 `UU`，因为还没 `git add`。
- 没有动：主仓、其他工作树（chat-edit、director、`/tmp/chat-merge-final`）、3000 端口。没有 push。

## 为什么这样做
之前 `git rebase --onto origin/main` 时，154 个冲突文件整份取了 main 一侧，导致 98 个 tsc 错误（旧功能依赖的定义被丢掉），分支不可用。这次改为真正的三方合并，两边的改动都保留。

## 已完成
1. 157 个冲突文件的冲突标记已全部清掉（`grep '^<<<<<<<'` 为空）。多数文件由子 Agent 逐 hunk 合并，规则是两边都保留，我那 8 个修复（`9e5fa770`..`30ce7a35`）以 HEAD 一侧为准。
2. 手工修的合并副作用：
   - `client/src/features/storyAgent/usePausedFrameChat.tsx`：删掉重复的第二个 `pinLive`
   - `server/services/previewCoverCopy.ts`：删掉重复的 `verifiedCopyPath`（保留带 `ThumbnailScope` 的那份）
   - `server/routers/chapters.ts`：删掉重复的 `editShotPlacement` / `chooseShotPicture`（保留带 `workingChapterId` 的那份）
3. 同步了 3 个旧断言：
   - `StoryboardEditRow.selection.test.tsx`：测试用的 react mock 补 `useContext`（新增 `VideoShotSoundContext` 后需要）
   - `editionRegression.guard.test.ts`：composer 条件改为含 `workspaceContext === "book"` 的新写法
   - `spine-bridge.test.ts`：`active={workspace === "editing" && activeStoryId !== null}`
4. `StoryAgentChat.tsx` 里，`pausedFrameChat.panel` 的两处渲染已去掉 `!activeSelection?.imageId &&`，所以选中图片时“已引用帧”卡片也会显示。这对应用户贴的那段对话里提到的现象，但**还没在浏览器里验证**。

## 验证结果（实际跑过的）
- `pnpm exec tsc --noEmit`：修完 `chapters.ts` 后输出 0 个 `error TS`；之后改了 3 个测试文件，**复查的那次 tsc 被中断，没拿到结果**。
- `pnpm feature:validate`：`Feature ledger valid: 105 cards`。
- vitest（`bookVideo` + `storyAgent` + `creationEditor` + `publishingAlbum`）：第一次 3 个文件 10 个失败，改完上面 3 处后，`editionRegression.guard`、`spine-bridge`、`StoryboardEditRow.selection`、`usePausedFrameChat` 共 4 文件 63 项通过。**这四个目录整体没有再完整重跑一遍。**
- 修完 3 个测试断言后又跑了一次 tsc：输出 0 个 `error TS`。
- `pnpm exec vitest run server shared`（后台跑完）：669 个文件中 9 个失败，6376 项中 14 项失败，6276 项通过。**这些失败还没有逐个查，不知道哪些是合并造成的，哪些在 `30ce7a35` 上本来就有。** 失败清单：
  - `server/_core/mediaRouteAuth.test.ts`（guest session）
  - `server/_core/sdk.session.test.ts`（guest session round-trip）
  - `server/repositories/boundaries.test.ts`（mutable runtime state 边界）
  - `server/routers.chapterDelivery.test.ts`（3 项）
  - `server/routers.publishingDraft.test.ts`（2 项，owned reference illustration）
  - `server/services/bookMjSecondOrder.test.ts`（2 项，slow accepted order）
  - `server/services/render/renderProfiles.contract.test.ts`（only render/executors.ts reaches provider runners）
  - `server/services/videoRegionalGrade.test.ts`
  - `server/services/warehouseCueOpening.test.ts`（2 项）
  - 查法：在 `30ce7a35` 上新建一个临时工作树跑同一批文件，对比哪些是合并新增的失败。`videoRegionalGrade` 和 guest session 两项可能依赖本机环境（ffmpeg、`.env`），先排除这点。

## 没做 / 没验证
1. 重跑 tsc（确认 0 个）。
2. 重跑 `pnpm exec vitest run server shared` 和前端四个目录，处理失败项。
3. `docs/features/feature-ledger.json` 的卡片是子 Agent 合的，`feature:validate` 通过，但 `extracted-frame-overlay-video`、`paused-frame-chat-reference`、`selection-scoped-chat-editing` 的 constraints 还没更新。
4. 浏览器实测（不要用 3000，它被 `/tmp/chat-merge-final` 占着）。至少要测：
   - 右键菜单 →「在当前剪辑中编辑这一处」
   - 选图后输入框出现缩略图 chip，包括输入框已有「第 03 镜 文字试稿」引用条时
   - 空输入框按 Enter 钉住播放头帧
   - 点击时间线图片 clip 插入 chip；点击 chip 跳转到那一秒
   - 用户的 3 个对话框用例：A 89–98s 空档的台词承接、B 68.392s 视频速度对齐、C 音乐层次（详见 `docs/handoff/INTEGRATION-2026-12-10.md`）。凡是会产生付费生成的，只看报价，不要确认。
5. 提交：全部通过后 `git add -A`（只在这个工作树）再 `git commit`，不要 push。
6. 合并时子 Agent 取了“旧 render 一侧”的地方（见下），建议抽查行为：
   - `server/services/bookShotVideoLink.ts`、`bookVideoRetry.ts`：取旧 render 版，丢掉了 main 的 `loadOwnedStoryTimelineEnvelope` 路径
   - `server/services/bookImageComposition.ts`：丢掉 main 的 `styleOnly` MJ 选项，由 `styleRef` 取代，没有逐行比对行为
   - `BookImageCompositionHistory.tsx` / `BookImageCompositionChat.tsx`：丢掉 main 的 `retryId` / `onRetry` 流程，改用 `ImageReceiptButton`
   - `BookStoryboardTable.tsx`：源文本定位保留 main 的精确匹配并加了 toast，条件改为 `!exact`
   - `BookModuleConvert.tsx`：main 的 `automaticMj` / `copyConsent` 被旧 render 的 `mjGateway` / `prior` 取代
7. 之前遗留：任务 3(b)（帧引用卡片点击跳转）没做；“点击引用”图标本身没测；`StoryboardEditRow.selection.test.tsx` 的失败现已确认是合并造成的并已修，不是历史问题。
8. 数据：《满城》里有我测试时留下的两张抽帧图（#2720、#2721），可以删。

## 如果合并要放弃
`git merge --abort` 即可回到 `30ce7a35`，该提交的内容完整，tsc 0、测试通过。不要用 `reset --hard`。

## 约束（沿用）
不动主仓、不 `reset --hard`、不删未提交改动、不改 3000 端口、不碰其他 Agent 的现场、不 push 到 main、不 force-push；正式发布要用户明确授权；测试只用免费抽帧，不触发付费生成。
