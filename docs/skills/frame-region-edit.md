---
name: frame-region-edit
description: 视频停在某个时间点时，用对话改这一帧的某块区域（抽帧、识别区域、局部改图、确认后推进到重新渲染视频）。
whenToUse: 用户说"这一帧""现在停住的画面""19 秒这里""把这块/这个地方改成…"，或播放头停在某处并要求改画面里的物体、颜色、区域，或要求改完图后重新生成视频时。
---

# 抽帧、区域识别、改图、推进到渲染

这条链路系统里已经做了一部分，**先复用，不要重写**。功能账本 id：`paused-frame-chat-reference`（working）、`chat-keyframe-region-review`（partial）、`chat-video-frame-references`（working）。动手前先 `pnpm feature:context --id <id>` 读约束和已知缺口。

## 一、用户看到的"小图标"

播放头停住（暂停）后，聊天框里出现当前帧的小图片标记，用户选中它再说话，就是对这一帧提要求。
- 前端：`client/src/features/storyAgent/usePausedFrameChat.tsx`、`views/PausedFrameBadge.tsx`
- 时间坐标：`client/src/features/storyAgent/timelineFeedbackLocation.ts` 的 `readFeedbackClock(storyId)` 返回 `positionMs`、`playing`、`range`
- 约束：暂停时才引用；CSS 心跳动画没有确定相位，会明确提示先关闭；未保存的临时剪辑预览不引用。

你的任务是确认这个图标在真实页面上能出现，并且点它之后请求里带的是当前播放位置（例如 19.616 秒），不是别的帧。

## 二、整条链路

1. **定位这一帧**：`creationAgent.chatFrameReferences`
   入参：`storyId, instruction, pausedFrame?, warehouseFrame?, stableShotId?`
   - `pausedFrame`：`{ storyId, timelineVersion, timelineFrame(30fps), hiddenVisualLayers[], width, height, displayedVideo?{takeId, sourceTimeSec}, imageMode:"source" }`
   - `warehouseFrame`：`{ storyId, takeId, sourceTimeSec }`（仓库里的视频）
   - 用户说"第 N 镜"这类明确目标，优先于播放头（见 `hasExplicitFrameTarget`）。
   - 这一步是免费的，只抽帧保存到仓库，不改剪辑线。
2. **识别要改的区域**：`frameRegionReview.turn`（`storyId, instruction`，可带已有 review）
   - 目前能按语义识别的目标只有 `forest 森林 / plane 飞机 / cloud 云 / city 城市`，范围可选 `all / left / right / top / bottom`（`shared/frameRegionReview.ts`）。
   - 用户说的对象不在这四类里（例如"左上角那盏灯"），不要假装能识别。先把抽出的帧用视觉能力看一遍，自己估计区域，描述给用户确认；或告诉用户目前只支持哪几类。
   - 范围必须让用户确认一次（预览轮廓，用户可修订），再往下走。账本里这一步叫"范围确认"。
   - 默认采样点是 15% / 50% / 85%，不是语义选帧。用户给了明确秒数就用用户的。
3. **改图**：确认范围后出局部候选（`frameRegionReview.generateCloud` 等，或聊天改图 `storyAgent.chatImageEditBatch`）。
   - **这一步花算力。** 先报价，用户明确说"确认"再提交。以前的批准不算数。
   - 候选在用户"采用"前不覆盖原图，原素材和剪辑线保留。
4. **推进到重新渲染视频**：候选被用户认可后，才进入视频报价。
   - 桥接：`client/src/features/storyAgent/frameReviewVideoBridge.ts` 的 `openReviewedVideo(plan)`，计划结构在 `shared/frameReviewVideo.ts`。
   - 约束：只支持**同一个 Take 的 2 到 5 张完整等间隔起止帧**，原 1:1 画幅，每段 1 到 8 整数秒、总时长能精确还原。不满足就明确告诉用户哪条不满足，不要强行报价。
   - 报价用既有的连续视频报价弹窗，付费必须由用户单独确认。
   - 单镜重试视频的接口是 `bookMedia.quoteVideoRetry`、`creationAgent.generateShotVideo`，先读入参。

## 三、"自动推进"的边界（硬规则）

用户希望"图改好后自动进入渲染"。可以自动的：抽帧、识别、出范围预览、整理好视频计划、打开报价弹窗。
**不可以自动的**：任何提交付费生成（改图、视频）。用户每一次花算力的动作都要单独确认，报价展示到金额合计。"自动推进"= 自动把下一步准备好放在用户面前，不是替用户点付费按钮。

## 四、已知缺口（诚实告知用户，不要掩盖）

- 区域识别只有 4 类，且远处小云、贴边物体可能漏选。
- 真实生成的美术效果多次未通过用户验收（森林配色、云）。每次出候选都要让用户选，不要宣称"已完成"。
- 完整视频流程在账本里仍是 partial，真实新视频质量和采用未验收。
- 刷新后未完成的聊天请求不会自动恢复。已保存的帧仍在仓库。

## 五、验证（先不花钱）

1. 在 `http://localhost:3000/editing?storyId=1226&chapterId=21&view=video` 播放后暂停在某处，确认聊天框出现小图标，且图标对应的时间等于播放头时间。
2. 只跑第 1 步（免费抽帧）：读 `chatFrameReferences` 返回，确认保存了一张图、`stableShotId` 对应当前镜头、剪辑线条目数未变。
3. 第 2 步只走到"范围预览"，截图或读数据确认轮廓位置，不点生成。
4. 第 3、4 步写出会发的请求和报价金额，**停下来等用户确认**，不提交。
5. 汇报区分：接口读回一致 / 前端可见。两者分开写。

## 六、两个表面：当前剪辑 vs 分镜版投影（2026-12-09 实测）

- 暂停帧写入点在 `client/src/features/creationEditor/views/EditingNleWorkspace.tsx` 的 effect（约 1238 行），条件：未播放、无视频/图片编辑器、无待写时间线、`activeStoryId` 非空、`pausedTimelineVersion != null`。
- **当前剪辑**：创建编辑器持有 `activeStoryId` 与 `materialState`，正常写入。
- **分镜版投影**（版本选择器停在「分镜版 · 全片工作稿」）：`edition` 分支把 `activeStoryId/materialState` 显式置空（约 853 行），`pausedTimelineVersion` 恒为 null。修法：用 `liveEditor` 的故事 id 与时间线版本，并把投影播放头用 `projectionFrameToStoryFrame` 映射成故事帧；另外写 `displaySeconds`（仅供显示，用户眼前的时间）。
- **映射规则**：投影条目 id 是 `edition-book-shot-21-<moduleId>`，故事时间线是 `book-shot-21-<moduleId>`。去掉 `edition-` 前缀后精确或唯一后缀匹配；匹配到多个或 0 个一律返回 null，并在聊天里显示「这一帧无法对应到当前剪辑」（`storySpine.pausedFrameUnavailable`），不静默、不猜帧。
- 实测：投影 19.60s → 故事帧 4128；当前剪辑 19.13s → 574；两者请求里都会带 `timelineVersion` + `timelineFrame`。
- 投影下聊天 `workspaceContext` 会是 `book`；暂停帧聊天要用 `videoWorkspace.view === "editing"` 放宽 `enabled`。
- **图标行为**：暂停即出现（`usePausedFrameChat` 的 `livePanel`），点击 `pinLive()` 钉为 manual 引用并免费抽帧；不要等用户打字。

## 七、区域识别的真实边界（2026-12-09）

- 目标是硬枚举：`shared/frameRegionReview.ts` `regionTargetSchema = z.enum(["forest","plane","cloud","city"])`。
- 本地 worker `scripts/frame-regions/worker.py` 是 grounded SAM + 7 个固定提示词（`tree foliage/paper airplane/clouds/buildings/ground/tree trunks/interface panel`），只暴露 4 个；服务逻辑按目标特化（森林/云各自一套）。
- **本机没有部署模型**：`m/.webdev/models` 下没有 clipseg/sam2，四类范围在这台机器上跑不起来。
- 四类之外的对象（城墙/人物/灯/天空…）：`unsupportedRegionTarget(text)` 命中时，服务直接回「只支持 森林/飞机/云层/城市 四类；其它对象可改用视觉模型框选（会先报价，确认后才调用）」，不分割、不调色、不改作品。
- 继续做非四类对象的两种路子：① 复用 `framePaletteEdit` 的读图（已返回 contours/anchor）做框选 + 预览确认（付费，先报价）；② 先部署本地模型再扩提示词与枚举，掩码质量仍需用户确认范围。

## 八、视频桥约束实测（《满城》，2026-12-09）

- `server/services/frameReviewVideo.ts` 要求：同一 Take 的 2–5 张关键帧、**原画幅 1:1**、每段 1–8 整数秒且能精确还原总时长。
- 13 个有视频镜头的当前 Take **全部 1:1**（16/16），所以 1:1 检查成立；仓库里另有 9:16 可用 Take（#1677/#1678），挂到镜头会被拒。
- 真正的限制是整数秒：13 镜里 7 镜只能正好 3 帧；**#20（5.3667s）与 #22（11s）没有任何可行帧数**。要放宽等于允许非等间隔/变速，会改变原片动作节奏——必须用户明确批准，并在报价里写明。

## 九、不花钱的端到端测试（问题一）

`server/services/frameRegionReview.test.ts` 里有一条走完 抽帧→定位范围→确认范围→本地调色候选→视频报价计划 的测试，全程测试替身（`inspect/recolor/store/videoPlan`），断言未调用 `cloudQuote`、抽帧阶段未读图、视频那步只拿计划与报价不购买。新增能力时把这套当模板。
