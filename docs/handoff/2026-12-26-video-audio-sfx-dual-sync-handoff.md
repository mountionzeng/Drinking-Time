# 交接文档：视频音画分离、全链路音效与双版本同步（2026-12-26）

> **阅读说明**：本文可独立阅读，不含任何密钥、密码或真实用户隐私。接手时请先核对本文第 10 节的工作树、分支与提交号，再按第 12 节阅读核心代码。

---

## 1. 当前负责的业务模块及产品目标

负责**视频剪辑与生成模块**中的三条声音与同步主线（`/editing` 剪辑工作室与分镜制作单）：

1. **音画自动分离**：视频渲染或采用/复用/追加上轨时，若素材自带音轨，自动拆到对应音频轨并静音原画面，避免重播与漏声。
2. **全链路音效（`sfx`）补齐与对齐**：补齐「分镜声音制作单 + 编辑对话 + 时间线」中缺失的拟音/音效链路；生成前自动读取同期全轨信息与实际渲染视频帧，使音效内容和起止秒数紧贴真实画面。
3. **双版本双向同步（零新增前端控件）**：每次修改文字版本（`scriptText`），提示词版本（`promptDraft` / `videoPrompt` / `cameraMove` / `sound` / `dialogue`）同步更新并回传剪辑栏、回写当前分镜稿章节；剪辑栏采用视频或生成音效时也反向同步文字版、提示词版与分镜稿章节。

---

## 2. 已完成的功能和实际完成程度

全部功能改动已提交为 **`48420ee78dae3d9d878da327c5c2accdfafd870b`（`48420ee7`）** 并快进合入远程 `origin/main`（**未部署**）：

| 子能力 | 状态 | 实际完成情况 |
| --- | --- | --- |
| 视频音画自动分离 | 已完成并单测验证 | `videoAudioSeparation.ts` 探测有效音轨（`ffprobe` + `volumedetect > -70 dB`）、提取 WAV、AI 成片入 `sfx` 轨、本地导入入 `source` 轨、静音原视觉片段；`linkedVisualSourceId` 泛化到全轨去重；多段拼接 `shotVideoSequence.ts` 保留音轨并补静音段。 |
| 分镜/对话 `sfx` 全链路 | 已完成并线上 3000 实测 | `bookShotSound`、`ShotSoundOrder`、`soundChat`、`timelineSoundChat`、`sfxRegenChatStore` 全面打通 `generate-sfx` 报价/确认/部分失败保留/补齐上轨；`+ → 音效` 弹窗自动预填当前镜音效意图。 |
| 纯英文 Foley 编译与防误读 | 已完成并试听验证 | `sfxPromptCompiler.ts` 通过 `gpt-4o-mini` 将中文拟音要求编译为纯英文 ASCII 物理声效描述；若残余 CJK 字符，在调用付费 ElevenLabs 前硬拦截（`not_charged_failure`，¥0）。 |
| 跨轨时间窗 + V2 > V1 覆盖裁决 + 302 视觉回退 | 已完成并实测验证 | `timelineWindowContext.ts` 汇总 `[startFrame, endFrame)` 内重叠的 V1/V2、C1 字幕、A1/A2+ 音轨；按 `compareVisualPriority(timelineRowVisualPriority(...))` 降序裁决，跳过被更高层遮挡 ≥ 80% 的底层镜头；抽 6 帧做 Foley 对齐；`visionChannel.ts` 支持 `fallback302Model`，按 `gemini-2.5-flash` → `gpt-4o-mini` → `ENV.vision302Model` 回退。 |
| 零前端改动双版本同步 + 章节回写 | 已完成并 3000 实测 | `shared/shotDualVersionSync.ts` + `storyShotFieldPatch.ts` + `shotChapterBackSync.ts` + `shotStoryboardSync.ts`：已接入 `storyAgent.updateStoryShotFields`、`creationAgent.{adopt,reuse,append}VideoTake`（锁外）及 `storyAudioGeneration.ts`（`VITEST` 环境下跳过）。 |
| 《满城》Story `1226` 实片验收 | 已完成（本地 `v387`） | `A3（音效）` 轨已就位 **11 段音效**（含第 01 镜 `#79` 裁剪至 `0–4.5s` 淡出、第 07 镜 `#90` `36.0–45.9s` 爆炸/冲锋枪/碎石脚步，已删旧错配 `#84`）；第 07 镜仅改 `scriptText` 即联动更新 `subject`、`promptDraft`、`videoPrompt`、`cameraMove`、`sound` 与 `storyboardFieldVersions`，并自动同步回第 21 章（`v172`，`sum(lineCount) = 107` 校验通过）。 |

---

## 3. 尚未完成的功能及已知 Bug

1. **外部视觉通道配置问题（已在代码侧绕过，未改 `.env`）**：
   - `openai-next` 的 `qwen3-vl-plus` 返回 `HTTP 400 Arrearage`（欠费/未充值）。
   - `302` 的 `VISION_302_MODEL=gemini-3-pro-preview` 偶发 `HTTP 502 upstream_error`；当前 `gemini-2.5-flash` 实测也可能偶发 500，最终由 `gpt-4o-mini` 兜底成功完成第 07 镜实片抽帧识别。建议后续排查 `.env` 中主用视觉通道配额。
2. **既有无关架构边界失败（未动）**：
   - `client/src/architecture-boundaries.test.ts` 25/26 通过；唯一既有失败为 `client/src/features/storyMailbox/CollaborationReviewDialog.tsx` 3 条未缩窄 `invalidate`（`chapters.list` / `chapters.get` / `chapters.bookEntry`），属其他模块历史问题。
3. **待扩展项（本阶段未纳入）**：
   - Story `1226` 中其余早期手动镜（如第 09 镜 `manual-sh09-mxt2lq34-7pvkw8`）尚未主动触发历史文字回填；新采用视频或编辑文字会自动补齐。
   - 整书级 `bookWorkflow` 文本版 ↔ 分镜版自动级联不在本阶段范围（目前收敛在剪辑内双版本 + 当前分镜稿章节回写）。
   - 供应商限流下的高并发批量音效排队与生产 MySQL 环境尚未在本轮压测。

---

## 4. 核心架构、数据流、关键文件和函数

### 4.1 音画自动分离
- [videoAudioSeparation.ts](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/server/services/videoAudioSeparation.ts)：`probeVideoAudioPresence`、`extractAudioWavFromVideo`、`resolveSeparatedAudioTrackKind`（AI→`sfx`、本地→`source`）、`separateVideoTakeAudioOnTimeline`。
- [visualClipEditing.ts](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/server/services/visualClipEditing.ts)：`mutePlacedVideoSourceForStory`（仅置 `effects.muted = true`）。
- [shotVideoSequence.ts](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/server/services/shotVideoSequence.ts)：`stitchCameraSequenceFiles` 保留子段音轨并对齐静音段。
- [timelineAudioModel.ts](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/shared/timelineAudioModel.ts)：`linkedVisualSourceId` 全轨去重；`insertAudioClip` 支持 `fadeInFrames` / `fadeOutFrames`。
- [creationAgent.ts](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/server/routers/creationAgent.ts)：在 `adoptVideoTake`、`reuseVideoTake`、`appendVideoTakeToTimeline` **锁外**调用 `separateVideoTakeAudioOnTimeline` 与 `syncStoryboardShotFromAdoptedTake`。
- **锁不变量**：`runMediaCommand` 与 `mutePlacedVideoSourceForStory` 内部会获取非重入 `withVisualEditServiceLock`，**严禁**在 `withVisualEditServiceLock` 回调内调用它们。

### 4.2 音效生成、英文 Foley 编译与跨轨/视觉对齐
- [sfxPromptCompiler.ts](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/server/services/sfxPromptCompiler.ts)：`hasCjkSpeechRisk`、`sanitizeFoleyEnglishPrompt`、`compileFoleySoundPrompt`。
- [storyAudio302.ts](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/server/services/storyAudio302.ts)：强制纯英文 Foley、残余 CJK 硬拦截（零扣费）、`prompt_influence: 0.6`、透传截断后的 HTTP 4xx 报错体。
- [timelineWindowContext.ts](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/server/services/timelineWindowContext.ts)：`isPlaceholderShotText`、`extractCleanTakePrompt`、`readTimelineWindowContext`（V2 > V1 覆盖裁决）、`sampleVideoWindowFrames`、`analyzeVideoWindowForFoley`（302 多模型回退 + 2 分钟全失败冷却）。
- [storyAudioGeneration.ts](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/server/services/storyAudioGeneration.ts)：`QUOTE_TTL_MS = 15m`；批量报价哈希校验忽略易变 `timelineWindowSummary`/`activeVideoSummary`；支持 `alignedWindow` 裁剪与淡出；单镜生成成功后回调 `syncShotSoundFromGeneratedAudio`。
- [sfxRegenChatStore.ts](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/client/src/features/creationEditor/timelineMedia/sfxRegenChatStore.ts) & [EditingStudioPage.tsx](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/client/src/pages/EditingStudioPage.tsx)：对话补齐音效报价/确认/部分失败保留；合并 `storyAgent.storyGet({ id })` 文本字段与 `storyMaterialState.shots`；`hasSfxCoverage` 要求重叠 ≥ 15 帧；重叠 ≥ 70% 去重时 V2 优先于被压住的 V1。
- [textComputeProvider.ts](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/server/_core/textComputeProvider.ts) & [visionChannel.ts](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/server/services/visionChannel.ts)：登记 `gpt-4o-mini` 视觉能力，支持按次指定 `fallback302Model`。

### 4.3 双版本同步与分镜稿章节回写
- [shotDualVersionSync.ts](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/shared/shotDualVersionSync.ts)：`isStructuredScriptText`、`mergeShotSoundText`、`buildStructuredShotScriptText`、`updateStructuredScriptSection`、`deriveDualVersionShotPatch`（复用 `bookShotDocument.ts` 与 `bookShotFormat.ts` 单一解析源）。
- [storyShotFieldPatch.ts](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/server/services/storyShotFieldPatch.ts)：`applyStoryShotFieldPatch` 在落库前调用 `deriveDualVersionShotPatch`，并用 `effectivePatch` 原子递增 `storyboardFieldVersions`。
- [shotChapterBackSync.ts](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/server/services/shotChapterBackSync.ts)：`applyShotPatchToStoryboardChapterBlocks`、`syncShotBackToStoryboardChapter`（关联书稿镜原地更新并对齐 `bookShotSourceHashes`；手动镜按幂等 ID `edit-${stableShotId}` 插入；严格保护 `![图片]`/`![有声书]`/`![音乐]` 行并通过 `validWritingStyle` 校验）。
- [shotStoryboardSync.ts](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/server/services/shotStoryboardSync.ts)：`extractCleanImagePrompt`、`buildSyncedShotPatch`、`syncStoryboardShotFromAdoptedTake`、`syncShotSoundFromGeneratedAudio`（统一走 `applyStoryShotFieldPatch`）。

---

## 5. 已确认的产品决策及其原因

1. **音画分离 + 缺音补全（方案 A）**：视频自带音频分离到对应轨（AI→`sfx`、本地→`source`），没有音效的镜头由 `eleven_text_to_sound_v2` 补齐，统一在多轨时间线混音。
2. **「音效」是「需要模拟的声音」，不是字幕**：严格归入 `sfx` / `sound` 轨，不混入字幕或旁白。
3. **生成任何声音前必须读取同期全轨信息与实际画面**：先看同时间窗 V1/V2、字幕、旁白、配乐与真实视频帧，避免声画脱节（如马停后还在跑、第 07 镜城门爆炸配成抬担架脚步）。
4. **双版本联动落在「剪辑内每镜双版本（文字版 ↔ 提示词版）+ 同步回当前分镜稿章节」**：改文字版自动同步提示词版与剪辑栏，剪辑栏换视频/生成音效也反向回写。
5. **自动同步提示词不触发付费重绘**：付费生成（视频/图/音乐/音效/旁白）仍须先列模型、参数与人民币报价，等用户针对当单回复「确认」。
6. **前端极简硬约束**：整个双版本同步过程**零前端新增**按钮、开关、面板或工具栏。

---

## 6. 明确否定过的方案及原因

- **否定把音效描述当作字幕/旁白处理**：用户明确纠正「这不是字幕，这是需要模拟的声音」。
- **否定为双版本同步或音画分离新增前端按钮/开关/工具行**：违反全局极简规范和用户明确要求「这个过程不要在前端添加任何不必要的东西」。
- **否定直接让 V1 书稿文本覆盖 V2 可见视频**：V2 是用户实际看到的画面，重叠去重和视觉上下文必须以 `compareVisualPriority` 高层优先。
- **否定在反向回填时调用 `migrateStoryPromptLineage`**：会导致 `videoCompilationId` 递增而刚采用的 take `promptCompilationId` 滞后，从而被误判为 `isStale: true`（已被回归测试捕获并移除）。
- **否定付费请求失败或 `submission-unknown` 后自动重试**：遵守账本幂等与零重复扣费铁律。

---

## 7. 踩过的坑、失败尝试和解决办法

1. **ElevenLabs 450 字符硬上限（HTTP 400）**：首次第 01 镜提示词 531 字被拒（已释放 ¥0）。解决：`sfx`/`ambience` 提示词收口到 ≤ 420 字，去掉音乐衔接与对白尾巴；同时在 `storyAudio302.ts` 暴露截断的 HTTP 4xx 响应体。
2. **ElevenLabs 把中文提示词朗读成语音（旧素材 `#77`，已移除）**：传入中文 + `Mood: 未标 · 起势` 会直接念字。解决：新增 `sfxPromptCompiler.ts` 译为纯英文物理 Foley + 残余 CJK 硬拦截。
3. **第 01 镜马停后仍有蹄声**：`take-1687.mp4` 实为 0–3.5s 骑行、4s 停住、8s 切城垛。解决：建 `timelineWindowContext.ts` 抽帧对齐并将 `#79` 裁到 `0.0–4.5s`、`fadeOutFrames: 18`。
4. **右侧对话批量补音效时漏镜与 `storyGet` 入参坑**：`storyMaterialState.shots` 不含文字字段；且 `storyAgent.storyGet` 参数名为 `{ id }`（不是 `{ storyId }`）。解决：在 `EditingStudioPage.tsx` 合并 `storyGet({ id })` 与 `material.shots`。
5. **批量报价中途报「方案已更新」或「报价已过期」**：前镜插入 SFX 产生 2 帧微重叠改变了 `timelineWindowSummary`，触发哈希不一致；5 分钟 TTL 过短。解决：`stripVolatileWindow` 忽略易变窗口摘要、`QUOTE_TTL_MS` 升至 15 分钟、`hasSfxCoverage` 改为 ≥ 15 帧重叠、部分失败仅保留失败项。
6. **内置浏览预览窗格默认静音**：用户反馈「目前我听不到端口的声音」，浏览器实测 A1/A2/A3 均未静音且全部 `/api/story-audio-asset/1226/*`（含 `#90`）返回 `200 OK`；系内置预览窗格不向本机扬声器输出音频，用本机 Chrome/Safari 打开刷新即可正常发声。

---

## 8. 必须保留的功能、交互和兼容性约束

- **全局极简交互与清理规范**：默认零新增常驻控件；优先复用既有对话/菜单/直接操作；收尾清理无用代码并汇报控件净变化。
- **付费红线**：任何付费模型调用前必须先列模型、参数、人民币报价，获用户当单明确「确认」后再发起。
- **模型偏好**：视频生成默认保留 **`Vidu 经济模式`（`viduq2-turbo`）**；豆包旁白保留火山直连 **`seed-tts-2.0`**；音效用 **`302-elevenlabs / eleven_text_to_sound_v2`**。
- **环境与数据铁律**：
  - `node_modules` 为软链（指向 `drinking-time-render/node_modules`），**严禁删除、重装或重建**。
  - 运行数据目录：`/Users/yuandai/Documents/New project/drinking-time-local`（含 `.env`、约 30MB `.webdev/local-persist.json`）。**禁止同时启动第二个写服务**，禁止在工作树内直接跑 `pnpm dev`。
  - 启动 3000 标准命令（先 `lsof -nP -iTCP:3000 -sTCP:LISTEN` 确认空闲）：
    ```bash
    cd "/Users/yuandai/Documents/New project/drinking-time-local" && PORT=3000 NODE_ENV=development LOCAL_COMPUTE_UNLIMITED=true API302_BASE_URL=https://api.302ai.cn TSX_TSCONFIG_PATH="/Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/tsconfig.json" node --env-file=.env --import tsx --watch "/Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/server/_core/index.ts"
    ```
- **热点文件行数基线（`architecture-boundaries.test.ts`）**：
  - `EditingNleWorkspace.tsx`：`3013 / 3014`
  - `CreationEditorContext.tsx`：`4313 / 4329`
  - `StoryboardEditRow.tsx`：`3964 / 3992`
- **章节与分镜保护**：任何写入 `storyChapters.blocks` 必须通过 `validWritingStyle(body, writingStyle)` 且不得删除/篡改 `![图片]`/`![有声书]`/`![音乐]` 行；反向回填不得覆盖手写书稿字段。

---

## 9. 与其他 Agent、业务模块的依赖关系

- **工作树隔离**：禁止触碰任何兄弟工作树（`drinking-time-render`、`drinking-time-render-20261219`、`drinking-time-ui-20261220`、`drinking-time-mancheng-v2`、`drinking-time-chat-edit` 等）。
- **并发协调**：动热区文件前阅读并登记 [SESSION-BOARD.md](file:///Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225/docs/handoff/SESSION-BOARD.md)；合并 `main` 前先 `git fetch origin` 检查其他 Agent 提交，禁止强推。
- **跨模块复用契约**：
  - `server/services/bookShotSync.ts`（章节→剪辑）与 `shotChapterBackSync.ts`（剪辑→章节）通过 `bookShotSourceHashes` 对齐避免来回覆盖。
  - 所有镜头字段写入统一经 `server/services/storyShotFieldPatch.ts` 的 `applyStoryShotFieldPatch`。
  - 音频混音播放统一经 `TimelineAudioEngine.tsx` 与 `shared/timelineAudioModel.ts`。

---

## 10. 当前工作树、分支、Commit ID 和合并状态

- **工作树路径**：`/Users/yuandai/Documents/Codex/2026-11-30/drinking-time-github-origin-main-users/work/drinking-time-video-20261225`
- **当前分支**：`feat/video-edit-gen-20261225`（跟踪 `origin/main`）
- **功能代码提交**：`48420ee78dae3d9d878da327c5c2accdfafd870b`（`48420ee7`，已合入并推送到 `origin/main`）
- **本次交接文档提交**：紧随 `48420ee7` 提交并快进合入 `origin/main`（最新 Commit ID 以 `git rev-parse HEAD` / 最终交付汇报为准）。
- **部署与清理状态**：**未部署**；**保留工作树与分支**（方便新对话直接接手，且本地 3000 守护进程仍从此目录运行）。

---

## 11. 已执行的测试、验收证据和未验证项

- **已通过验证（`48420ee7`）**：
  - `pnpm check`（`tsc --noEmit`）：0 错误。
  - `pnpm feature:validate`：105 cards 合法。
  - `pnpm migration:verify`：46 migrations 合法（最新 `0045_mini_payment_checks`）。
  - Vitest 21 套定向回归：**177 / 177 全部通过**（覆盖 `timelineAudioModel`、`soundChat`、`renderContextPack`、`shotDualVersionSync`、`shotSoundChat`、`sfxRegenChat`、`TimelineAudioEngine`、`bookShotSound`、`bookShotSync`、`videoAudioSeparation`、`sfxPromptCompiler`、`storyAudio302`、`storyAudioGeneration`、`timelineWindowContext`、`timelineSoundChat`、`shotStoryboardSync`、`shotChapterBackSync`、`visionChannel`、`textComputeProvider`、`routers.storyShotFields`、`routers.creationAgentAdoptPrimary`）。
  - `client/src/architecture-boundaries.test.ts`：25 / 26 通过（热点行数与 DB 边界全过，仅既有无关 `CollaborationReviewDialog.tsx` 3 条未缩窄 invalidate）。
  - `pnpm build`（含 `verify:draft-safety`、`vite build`、`esbuild`）：通过。
  - 3000 `/healthz`：`ok`；实机浏览器验证《满城》`A3（音效）` 11 段未静音且 `/api/story-audio-asset/1226/*` 均 `200 OK`；`read_file` 实际试听 `#79`（`0–4.5s` 蹄声停歇）与 `#90`（`0–9.9s` 炮火爆炸+冲锋枪+碎石脚步+二次爆燃）音画同步、无中文误读。
- **未验证项**：
  - 本机扬声器/外放主观听感（待用户在 Chrome/Safari 自行试听 `v387`）。
  - 生产环境部署与真实 MySQL 并发回归。
  - 供应商限流下的批量并发压测。

---

## 12. 下一阶段的开发建议及推荐阅读顺序

**开发建议**：
1. 收集用户在 Chrome/Safari 试听《满城》`v387`（11 段音效，尤其第 07 镜 `00:36` `#90`）的主观反馈，按需微调单镜音量/淡入淡出或重绘某镜。
2. 如需给历史手动镜（如第 09 镜）补齐结构化文字/提示词与第 21 章回写，直接通过 `storyAgent.updateStoryShotFields` 或采用视频流程触发（无需改库）。
3. 若后续要解决视觉通道稳定性，核查 `.env` 中 `openai-next` 账户余额及 `VISION_302_MODEL` 选型（优先稳定低延迟多模态模型）。
4. 若需要整书级 `bookWorkflow` 版本联动，建议单独设计并先确认是否需要用户可见版本切换，不要破坏当前零前端增量的编辑内双版本闭环。

**推荐阅读顺序**：
1. `docs/handoff/SESSION-BOARD.md`（顶部近期动态与热区协议）
2. `shared/shotDualVersionSync.ts` → `server/services/storyShotFieldPatch.ts` → `server/services/shotChapterBackSync.ts` → `server/services/shotStoryboardSync.ts`
3. `server/services/timelineWindowContext.ts` → `server/services/sfxPromptCompiler.ts` → `server/services/storyAudioGeneration.ts`
4. `server/services/videoAudioSeparation.ts` → `shared/timelineAudioModel.ts`
5. `client/src/features/creationEditor/timelineMedia/sfxRegenChatStore.ts`
