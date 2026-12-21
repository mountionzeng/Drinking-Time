# 剪辑时间轴简洁化（视觉样式，交接给主开发 Agent 合并发布）

分支 `feat/ui-design-20261220`，基线 `feat/render-continue-20261219` 的 `80e30507`。

## 改了什么

只改 className，不改逻辑、tRPC 入参和 `data-testid`：

- 轨道标签 V1/V2/V3（`StoryboardVisualLayerRow`）、C1（`SubtitleTrackRow`）、A1/A2/A3（`AudioTrackRow`）、镜头行标签（`StoryboardEditRow`）、情绪曲带「弧」（`TimelineEmotionArcRow`）：去掉蓝/绿/橙色底块和加粗，统一为 `font-mono text-[10px] font-medium text-muted-foreground`。
- 选中镜头后的目标徽标（`TimelineContextActionBar` 的 `context-bar-target-badge`）：去掉灰底，改为 `text-foreground/70`。

共 6 个文件，7 行新增、13 行删除。

### 时间刻度与情绪曲线合成一行

原来「时间」刻度条（24px）和「弧」情绪曲线行（40px）上下两行。现在合成一条 44px 的带子：

- `StoryboardTimelineRuler.tsx`：刻度行固定在网格第 1 行，高度改为导出常量 `STORYBOARD_RULER_HEIGHT = 14`，表头背景透明且不拦截指针（`pointer-events-none`），刻度格 `z-30` 叠在曲线上方。点击/拖动跳转、悬浮时间码、红色播放头逻辑不动。
- `TimelineEmotionArcRow.tsx`：曲线行也在网格第 1 行，`EMOTION_ARC_HEIGHT` 40→44，`ARC_PAD_TOP` 11→19（顶部让出刻度的位置）。阶段标签（开场/起势/转折）统一放在节点下方，曲线低处时放上方。节点拖动、弹层、红色细线不动。
- 由于刻度格叠在曲线行上方，**刻度条 14px 高的区域内无法拖动弧线节点**；节点最高点位于 y=19 以下，不在这个区域内。

## 验证

- `tsc --noEmit` 0 错误。
- `vitest run client/src/features/creationEditor`：731 项通过、42 项失败。42 项全部在 `StoryboardEditRow.test.tsx`，报 `Unable to find tRPC Context`。**暂存本次修改后基线同样是 42 项失败，与本次改动无关**，是测试缺 tRPC Provider 的既有问题。
- 合并后：预览里刻度与曲线同在 y=199，高度 14 和 44，V3 起点从 283 上移到 271；点击刻度条红色播放头从 0 跳到 462px；前 5 个弧线节点中心命中测试指向节点自身。
- 前端预览（只跑前端，`/api` 转发到 3000）打开 storyId=1226 视频页，用 `getComputedStyle` 核对：标签背景全部透明、字色统一、字号 10px，徽标背景透明。

## 没验证

- 暗色主题、窄屏、触屏下的观感。
- 选中/拖拽/多选等交互态下的外观（只看了静止态）。
- 功能账本未改，未跑 `pnpm feature:validate`。

## 合并

从 `80e30507` 切出，与主线无其他分歧，预期可快进合入 `feat/render-continue-20261219`。未 push、未合并、未部署。

## 追加：操作栏横向滚动与整条时间轴隔离

选中镜头后出现的「切一刀 / 抽帧 / 交给聊聊 …」操作栏，原来是 `gridColumn: 1 / -1` 的一格，按钮多了会跟着整条时间轴一起横向滚走。

- `TimelineContextActionBar.tsx`：内层改为 `sticky left-0 w-[100cqw] overflow-x-auto overscroll-x-contain`，隐藏滚动条。宽度等于时间轴可视宽度，按钮超出时只在栏内滚。
- `StoryboardReviewBoard.tsx`：时间轴滚动容器加 `[container-type:inline-size]`，供 `cqw` 取值。**注意**：这会让该容器成为 size containment 的包含块，其内部 `position: fixed` 不受影响，但如有依赖它尺寸的后代需留意。
- 预览实测：滚操作栏时整条时间轴 scrollLeft 不变（0）；滚时间轴 200px 时操作栏位置不变（x=356）。
- 仅改 className，未动 `data-testid`（新增 `timeline-context-action-bar-scroller`）。

## 追加：已删除的空音轨刷新后不再回来

`AudioTrackRow.tsx`：「删除空音轨」原来只存在组件内存里，刷新即丢，A3 会重新出现。现在按故事写入 `localStorage`（键 `dt:audio-dismissed-empty:<storyId>`）。这是行为改动，不是纯样式；仅本机浏览器有效。

### 修正：操作栏要能用触控板自己左右滑

上一版只做了「栏内可滚」，但整条时间轴在 `storyboardViewportGestures.ts` 里监听了横向 wheel 并 `preventDefault`，栏上的左右滑还是被它抢去平移整条时间轴。

- `TimelineContextActionBar.tsx`：滚动层加 `data-own-horizontal-scroll`。
- `storyboardViewportGestures.ts`：横向 wheel 若落在带该属性、且确实溢出的元素里，直接放行给它自己；双指捏合缩放（ctrl/meta）仍归时间轴。没有溢出时照旧平移时间轴。
- `storyboardViewportGestures.test.ts` 新增一条用例。
- 预览实测（真实滚轮落在操作栏上）：操作栏 scrollLeft 0 → 95.5（到头），时间轴 scrollLeft 保持 0。

### 情绪曲带改成竖线

`TimelineEmotionArcRow.tsx`：平时每个镜头只画一根从底部到张力高度的竖线（`data-testid="emotion-arc-stem-<stableShotId>"`），不再画连续曲线和渐变面积。拖动某个节点调张力时才出现连起各节点的线（`emotion-arc-drag-line`），松手即消失。节点、点击弹窗、保存逻辑不变。`TimelineEmotionArcRow.test.tsx` 中原来断言 `<path` 的一条改成断言竖线存在、静止时没有 `<path`。

预览实测：9 个镜头 9 根竖线、0 条 path；模拟按下并下拖时出现连线、竖线随之变短，回到原位松手后连线消失，数据版本未变（344）。

### 情节阶段扩充（改了 shared/，需要另一个 Agent 知情）

用户明确同意改 `shared/storyArcTimeline.ts`（本地规则，不调用任何模型，零付费）。

- 阶段从 5 个扩到 12 个：开场、铺垫、起势、冲突、受挫、悬念、转折、反转、高潮、释然、收束、余韵。原 5 个核心阶段（`STORY_ARC_CORE_BEATS`）全部保留，库里 `beat` 本来是自由文本，**无需迁移**，旧数据原样可用。
- 新增 `storyArcCoreBeat(beat)`：每个细阶段映射回一个核心阶段（如 受挫/反转→转折，悬念/冲突/铺垫→起势，释然/余韵→收束）。走势判断与节奏提示仍按核心阶段算，所以节奏预算 `narrativeRhythm.ts`、`publishingArticleVideo.ts` 等只认 4 个旧阶段的地方不受影响。
- 自动判断：补了反转、受挫、冲突、悬念、释然、铺垫、余韵的台词线索词；用户手写的 beat 永远优先，不被覆盖。悬念/反转/余韵各有一句专属节奏提示。
- 行为变化：原来写成「转折」的“强攻受挫、一人牺牲”现在显示「受挫」。`storyArcTimeline.test.ts` 里对应断言已改为 `受挫`（核心阶段仍是转折），并新增 11 条用例。
- 前端：弹窗阶段按钮自动变成 12 个；阶段标签直接显示原文，不走 i18n。
- 不影响：`shared/narrativeRhythm.ts`、`shared/publishingArticleVideo.ts`、`server/**` 未改。
- 已知风险：关键词是启发式的，如“不知道/谁/为什么”会判为悬念，可能有误判；用户手动选阶段始终有效。

### 修复：放在 V2 的镜头，其内部视频片段在时间线上看不见

现象：第 08 镜（`manual-sh09-…`）的 Take 1782/1783 在仓库里显示「已放入第 08 镜 段1/段2」，时间线上却看不到。

原因（用 storyMaterialState 的实际数据核对）：该镜本身在 V2（`visualLayer: 1`），它的两个视频片段 `camera-seg:1/2` 的 `visualLayer` 是 0，且 `visualClipsReplacePrimary: true`。V1 主轨（`StoryboardEditTrack`）把「层号大于 0 的镜头」整个跳过（`excludedShotIds`），V2 行又只画层号等于 2 的片段，所以层号为 0 的片段两边都没人画。数据完整，纯渲染遗漏。

修复：`StoryboardEditRow.tsx` 在 V1 主轨里，对被排除的镜头补画它层号为 0 的片段（复用 `StoryboardOwnedVideoClipBlock`，选中、拖动、右键菜单、键盘微移都沿用）。未改任何数据，未改 `shared/`。

没处理的问题：片段层号 0 而镜头层号 1 本身就不一致，是之前「把镜头拖到 V2」时没有把它的内部片段一起换层。这里只让它们看得见，没有改写数据；需要的话应在移动镜头的命令里处理（属于 `shared/`/`server/`，未动）。

实测：预览里 V1 出现 `storyboard-owned-video-clip-1-camera-seg:1/2`，宽度各 42px，相邻排列。

### 调整：弧线带从上到下 = 阶段文字 → 节点竖线 → 时间刻度

用户要求「时间刻度数字在最下面，上面放文字」。`TimelineEmotionArcRow.tsx` 带子 `EMOTION_ARC_HEIGHT` 44→52，阶段文字固定在最上（top 2px），节点和竖线在中间，竖线从刻度线上方向上长；`StoryboardTimelineRuler.tsx` 的刻度条（`STORYBOARD_RULER_HEIGHT` 14）用 `alignSelf: end` 贴在带子底部。「弧」表头只占上面 38px，「时间」表头占下面 14px。

顺带修了上一版的重叠：「时间」表头原来是透明且和刻度格同层，横向滚动时 `00:30` 这类数字会从它下面透出来叠在字上。现在表头恢复不透明背景并提到 `z-40`，高于刻度格的 `z-30`。

实测：滚动 300px 后「时间」表头位置 (356,237,48×14)，该点最上层元素就是表头本身。

## 弧线带：时间与剧情合一、颜色跟随界面风格（仅前端）

- 每镜一根竖线，竖线位置改为该镜**开始时间**（原为镜头中点），竖线底部标 `mm:ss`（`emotion-arc-time-<id>`）；相邻标签间距不足 32px 时跳过，放大后逐步显示。
- 标尺行新增 `compact` 属性（仅编辑视图传入）：不再画刻度数字，只留细刻度；点击/拖动定位、悬停时间码、`storyboard-ruler-playhead` 不变。
- 颜色全部改用 `--nayin-accent / -dim / -bright / --nayin-glow`，随五行（金木水火土）和默认「拾光」风格自动切换，不再有写死的棕色。
- 不涉及 `shared/`、`server/`。

## 背景与按钮观感（仅前端）

- 弧线带背景改为 `var(--background)`，与下方轨道区一致，去掉渐变；阶段文字改用 `--nayin-accent`、向左挪了 10px，躲开圆点。
- 操作栏背景从透明改为 `var(--background)`；按钮边框用 `--nayin-accent-dim`、字重 medium，更醒目，且随五行风格切换。

## 操作栏按钮改用 pill 样式（仅前端）

- 抄「基于当前内容生成」（StudioCreateMenu）：圆角 pill、边框 `--panel-border`、文字 `--nayin-accent`、hover 浅底；删除保持红色文字。颜色随五行与拾光风格切换。

## 操作栏按当前状态取舍按钮（仅前端）

- 「空白处」优先于「激活镜头」：播放头落在没有画面的空白区域时，即使镜头仍激活，也显示「空白补齐」，不再误显示镜头操作。
- 镜头域：「切一刀」「抽帧」在当前不可用时直接不渲染，不再出现禁用态；上移/下移合并为一个按钮（V1 只能上移、顶层只能下移），层数小于等于 1 时不显示。
- 片段域（图片/视频片段）：上移/下移同样合并为一个按钮。
- 新增测试：空白优先于激活镜头、不可用按钮隐藏、层按钮合并。

## 播放头帧引用按钮放进输入框（仅前端）

- 「播放头 · 全片 Ns」按钮从输入框上方移进输入框内部（attachedFrame），打字时一抬眼就能看到。
- 文字简化：去掉「点击引用」，只留时间。
- 回车拦截：输入框里有文字时，回车优先引用播放头这一帧，再按一次才发送（InlineChatComposer 新增 onEnterBeforeSubmit）。

## 「交给聊聊」改为「引用到对话」，与输入框播放头按钮合一（仅前端）

- 操作栏三处（镜头、片段、只读）按钮改名「引用到对话」，点击先派发 `dt:playhead-frame-to-chat`（`sendPlayheadFrameToChat`，frameNavigation.ts），由 usePausedFrameChat 调 `pinLive()` 把播放头这一帧放进对话框；对话框没接住时退回原来的选中镜头 / chat 命令。
- 输入框内按钮文字改为「引用 Ns 画面」。
- 修正上一版回车逻辑：同一帧只在第一次回车时引用，再按回车正常发送（`pinLiveOnEnter`，按 storyId:timelineVersion:timelineFrame 记住）。上一版在可多次插入帧图标时，回车会一直引用、发不出去。
- 删除未使用的 `PAUSED_FRAME_ENTER_EVENT`。

## 「引用 Ns 画面」按钮位置（仅前端）

- 按钮从输入框开头移到文字后面：InlineChatComposer 把 attachedFrame 渲染到 textbox 之后，并让 textbox 按内容宽度（fit-content、不再 flex-1）；文字到换行处按钮自然落到下一行。
- 输入框不再撑满整行后，点击它右边的空白区域也能把光标放回文字末尾（wrapper 上的 onMouseDown）。

## 左右键按秒移动、点时间轴任意位置落播放头（仅前端）

- 左右键：时间轴快捷键（storyboardEditShortcut）改为 ←/→ 一次 1 秒，Shift+←/→ 逐帧；预览区（EditingNleWorkspace 的 onKeyDownCapture）同样改为一次 30 帧。测试同步更新。
- 点击定位：新增 `storyboardClickToSeek.ts`，在编辑视图的滚动视口上用捕获阶段记录按下点、松开后（setTimeout 0，让各轨道自己的选中/菜单先处理）按点击 x 落播放头。拖动超过 4px、右键、带修饰键的点击不触发；表头、操作栏、时间标尺、菜单/对话框、表单控件排除。
- 预览实测（5200，故事 1226 当前版本）：点空 V3 轨 → 00:22；点剧情带 → 00:39，未弹出阶段编辑；点 A2 音乐片段 → 片段被选中且播放头落在点击点（误差 1px）；点字幕 → 字幕被选中且落到 51.0s（计算值 51.05s）；→ 三次 00:51→00:54；Shift+← 一次 54.033→54.000。
