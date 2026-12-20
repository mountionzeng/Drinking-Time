# 剪辑时间轴简洁化（视觉样式，交接给主开发 Agent 合并发布）

分支 `feat/ui-design-20261220`，基线 `feat/render-continue-20261219` 的 `80e30507`。

## 改了什么

只改 className，不改逻辑、tRPC 入参和 `data-testid`：

- 轨道标签 V1/V2/V3（`StoryboardVisualLayerRow`）、C1（`SubtitleTrackRow`）、A1/A2/A3（`AudioTrackRow`）、镜头行标签（`StoryboardEditRow`）、情绪曲带「弧」（`TimelineEmotionArcRow`）：去掉蓝/绿/橙色底块和加粗，统一为 `font-mono text-[10px] font-medium text-muted-foreground`。
- 选中镜头后的目标徽标（`TimelineContextActionBar` 的 `context-bar-target-badge`）：去掉灰底，改为 `text-foreground/70`。

共 6 个文件，7 行新增、13 行删除。

## 验证

- `tsc --noEmit` 0 错误。
- `vitest run client/src/features/creationEditor`：731 项通过、42 项失败。42 项全部在 `StoryboardEditRow.test.tsx`，报 `Unable to find tRPC Context`。**暂存本次修改后基线同样是 42 项失败，与本次改动无关**，是测试缺 tRPC Provider 的既有问题。
- 前端预览（只跑前端，`/api` 转发到 3000）打开 storyId=1226 视频页，用 `getComputedStyle` 核对：标签背景全部透明、字色统一、字号 10px，徽标背景透明。

## 没验证

- 暗色主题、窄屏、触屏下的观感。
- 选中/拖拽/多选等交互态下的外观（只看了静止态）。
- 功能账本未改，未跑 `pnpm feature:validate`。

## 合并

从 `80e30507` 切出，与主线无其他分歧，预期可快进合入 `feat/render-continue-20261219`。未 push、未合并、未部署。
