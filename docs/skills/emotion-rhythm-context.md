---
name: emotion-rhythm-context
description: 给叙事做情绪冲突与节奏曲线，并保证渲染任何画面、视频、音乐、旁白、字幕之前，都能看到同一镜头其他媒介和前后镜头的信息，作为渲染依据。
whenToUse: 用户说叙事太平、没有起伏、没有冲突、节奏单调、要有情绪转折、要影响观众；或要求渲染/生成图片、视频、音乐、配音、字幕时需要参考同镜头其他内容和前后镜头时。
---

# 情绪冲突、节奏曲线、渲染前信息包

两件事必须同时做，缺一不可：
A. 叙事要有情绪冲突，并反映到画面节奏。
B. 渲染任何一种媒介之前，生成请求里必须真实带着同一镜头和前后镜头的其他媒介信息。

先读账本：`pnpm feature:context --id shared-creation-emotion`。这个功能状态是 partial，不能破坏它已有的情绪单源、CAS 保存和对话入口。

## A. 情绪冲突与节奏

### 系统里已有的东西（复用）

- 情绪意图：`shared/creationEmotion.ts`，作用域 story / chapter / shot，`resolveCreationEmotion` 合成当前镜头生效的情绪。
- 情绪拍点：`storyboardEmotionBeats` 把情绪意图分到 开头 / 发展 / 结尾，并给出 picture、video、sound、music 四条轨各自的建议。
- 镜头字段：`beat`（含"转折"）、`emotionCharge`、`emotionDelta`、`mood`、`durationMs`、`cameraMove`、`shotType`、`sound`、`transitionIn/Out`。可通过 `storyAgent.updateStoryShotFields` 改。
- 情绪读写入口：`creationEmotion.get / preview / save / usage`。

### 现有设定为什么导致平整（已定位，改之前先核对）

- `server/services/shotPromptComposer.ts`：非转折镜头的提示词写的是"如实镜像用户材料，保持克制，不额外制造冲突"，负向提示词写"不要夸张戏剧化"。
- `describeDelta` 只比较相邻两镜的情绪标签。同标签就写"延续，只看细微浓度变化"，没有强度，也没有全片曲线。
- 这个组合器只在 `server/archive/shotSynthesis.ts` 生成分镜文字时用，不在渲染图片或视频时用。

### 做法

1. **先读，不要先改。** 取故事全部镜头，列成一张曲线表：镜号、时长、情绪标签、强度 1 到 4、`beat`、`emotionDelta`、台词摘要。强度没有字段时，用情绪意图的 `signals[].intensity` 或自己判断并标明"推断"。
2. **诊断平整度。** 满足以下任意几条就算平整，并说出具体镜号：
   - 连续 3 镜以上同一情绪标签。
   - 全片没有 `beat = 转折` 的镜头，或只有一个。
   - 强度最大值和最小值只差 1。
   - 时长几乎一致（例如全是 4 到 6 秒），没有快慢变化。
   - 镜头语言（景别、运镜）连续重复。
3. **只用已有素材造冲突，不编造事实。** 冲突来自对比，不来自新事件。《满城》是真实历史事件，禁止新增史实、伤亡、人物。可用的对比手法：
   - 期待与落空（日本宣布投降，可守城的人还在加强防守）
   - 靠近与受挫（部队靠近，南门受挫）
   - 静与动、近与远、有声与无声
   - 同一场景前后两次出现，状态不同
4. **把强度变化落到节奏。** 强度、时长、镜头语言、声音要联动：

   | 情绪强度变化 | 时长 | 景别与运镜 | 声音 |
   |---|---|---|---|
   | 积蓄、压抑 | 拉长，停留 | 固定或缓推，景别收紧 | 音乐渐弱，环境声压低 |
   | 爆发、转折 | 突然缩短或突然拉长 | 景别跳变，切入点要硬 | 留白一拍，或音乐骤起 |
   | 余波 | 拉长 | 拉远，慢摇 | 单一声部，或无乐 |

   所有这些都落到已有字段：`durationMs`、`shotType`、`cameraMove`、`beat`、`emotionDelta`、`sound`、`transitionIn/Out`。
5. **先给方案，再落改。** 整条曲线是对叙事的大改动，先输出"现状曲线、问题镜号、建议改法、改哪些字段"的对照表，等用户点头再写入。写入后每个字段旧值要能恢复。
6. **改完看效果，别只看字段。** 读回曲线表，确认转折镜头出现、强度范围拉开、时长不再均匀。

## B. 渲染前信息包（核心要求）

用户反复要求：渲染任何一个音乐、文字、美术之前，都要看到当下对应的其他画面信息，并把它们当渲染依据。

### 信息包内容（每次渲染前现取，不用缓存）

对目标镜头 N：
- **本镜其他媒介**：画面描述（subject/action/location/shotType/cameraMove/timeLight/mood）、台词与旁白文字、字幕条目、声音方案（sound、配乐方向、已挂的音轨）、已有图片或视频的提示词。
- **前后镜头**：N-1 和 N+1 的一句话摘要、情绪、强度、`transitionOut / transitionIn`。
- **全片位置**：情绪曲线上的位置（开头、发展、转折、结尾）和 `emotionDelta`。
- **生效的情绪意图**：`resolveCreationEmotion` 的结果，以及用户明确写的各媒介方向（`mediumDirections`，用户明说的优先）。

### 每个渲染入口各自必须带什么

| 渲染什么 | 入口 | 必须看到 |
|---|---|---|
| 图片 | `server/services/imagePromptDirector.ts`（`directImagePrompt`） | 台词与旁白、声音和配乐方向、前后镜头与情绪、情绪位置 |
| 视频 | `videoPromptDirector.ts`、`videoShotContext.ts` | 同上，再加首尾帧、前后镜转场 |
| 音乐 | `storySoundDirector.ts`、`storyAudioGeneration.ts`、`shot-sound-order` | 本镜画面描述和已出图、情绪强度、前后镜音乐是否衔接 |
| 旁白 | `storyNarration.ts` | 画面描述、字幕时长、情绪强度和位置 |
| 文字 | `textDraftPrompt.ts`、`shotTextTrials.ts` | 画面、声音、前后镜 |

### 怎么证明"真的看到了"（过去一直没做到的就是这一步）

声称做了没有用，要用**发给供应商的最终请求文本**证明：

1. 渲染前，把信息包展示给用户，并显示到报价里（用户在确认费用的同一处能看到依据）。
2. 用项目里的模拟供应商（返回真实 WAV 或占位图的那个，不花钱）触发一次渲染，抓出**最终发出的提示词**。
3. 在最终提示词里逐项核对信息包字段是否出现。缺哪项就是没接通。
4. 同一镜头改一个邻居信息（例如把前一镜情绪从平静改成恐惧），再抓一次，最终提示词必须随之变化。不变就说明只是被"带上"而没有被"使用"。
5. 这两次抓取对比写成测试，进入 vitest。没有这条测试，不得宣称完成。

### 禁止

- 禁止只在提示词模板里加一句"请参考上下文"而不真实传入数据。
- 禁止用缓存的旧信息包。
- 禁止在没抓到最终请求文本前汇报"已接通"。
- 禁止提交任何付费生成，需要时报价并等用户确认。
- 禁止新增史实或人物。

## C. 渲染前信息包：已实现与验收方式（2026-12-09）

- 统一函数 `shared/renderContextPack.ts`：`buildRenderContextPack` / `renderContextFromStory`（按 stableShotId 优先、shotNo 兜底，带 `edition-` 前缀与 `book-shot-` 前缀的唯一后缀匹配）/ `renderContextPackText`（带「【渲染前信息包】」标记，便于断言）。七项：台词与旁白、声音与配乐方向、画面描述、前一镜、后一镜、情绪与强度、全片位置；每次请求现取；清洗掉 `/api/...` 与 URL 噪音。
- 已接入：图片 `imagePromptDirector.userContext` 与生产路径 `creationAgent.directPromptFromReference`；视频 `directVideoPrompt`（userContext + 回退工程提示词）与 `shotVideoDirection`（全片位置）；音乐 `composeStorySceneAudioPrompt` 且 `quoteStorySceneAudio` 现取台词/前后镜音乐/全片位置；文字 `compileTextDraftPrompt` 第 10 个入参（镜头级 `shotTextTrials` 在用）；付费改图 `framePaletteEdit.paletteEditMessages`。
- 报价可见：音乐 `useTimelineMediaController` 的 `reviewQuote`；视频 `ChatVideoCuePlan`；图片 `useShotImageRender` 的 `confirmImageCost`（都显示「渲染依据」逐行）。
- 验收测试：`server/services/renderContextPack.test.ts`（含「只改前一镜情绪 平静→恐惧，最终请求必须变化」与「不把素材地址带进提示词」）、`renderContextPack.baseline.test.ts`（改前抓取）、`framePaletteEdit.test.ts`（断言最终请求含「【渲染前信息包】」与同镜台词/声音）。
- 未接：旁白 TTS 只有 `text + voice`，没有提示词通道（建议把信息包放进报价与生成回执，不改朗读文字）；故事级文字草稿（无镜头目标）。

## D. 二-A 只读诊断模板（2026-12-09 对《满城》22 镜实测）

- 表列：镜号 / 时长 / 情绪 / 强度 / `beat` / `emotionDelta` / 台词前 15 字。数据源 `storyAgent.storyGet → body.shots`，强度优先取 `body.creationEmotion`（`resolveCreationEmotion` 的结果），没有就标「推断」。
- 平整判据（命中任意一条就报具体镜号）：连续 3 镜以上同标签；无 `beat=转折` 或只有一个；强度极差 ≤1；时长几乎一致；镜头语言连续重复。
- 《满城》实测结论：22/22 镜 `emotion="未标"`、`beat` 除第 1 镜开场外全是「起势」、**0 个转折**、无强度字段、时长 8–16s 但 19 镜落在 8–12s、`shotType` 前 11 镜与后 11 镜各自完全相同、**0 个转场**；故事级 `creationEmotion` 不存在。
- 建议只能用已有素材的对比：期待与落空（投降/拒降）、靠近与受挫（部队靠近/南门受挫）、静与动（合影/攻城）、有声与无声（无旁白镜）。禁止新增史实、伤亡、人物；《满城》是真实历史。
- `server/services/shotPromptComposer.ts` 的措辞会压制起伏：「不额外制造冲突或重大事实」+ 负向「不要夸张戏剧化」，`describeDelta` 只看相邻两镜标签。改法：换成「只用已有材料做对比，不新增史实」，负向改成「不要夸张戏剧化，但必须有明确的情绪位移」，并接入强度与全片位置。注意这个组合器只被 `server/archive/shotSynthesis.ts` 使用，渲染路径走信息包。
