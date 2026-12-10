---
name: shot-sound-order
description: 用聊天给视频分镜表加配乐与配音：改参数、报价、确认、生成、挂轨并核对音轨落点（拾光本地 3000 开发流程）。
whenToUse: 用户要求给分镜表按镜头时间配乐/配音、改声音参数、问声音报价，或核对生成的声音是否落在剪辑时间线上时。
---

# 分镜声音订单（配乐与配音）

## 先看环境

- 源码工作树 `d`：只改代码，**不要在 worktree 里启动 dev server，也不要往它的 `.webdev/` 写业务数据**。
- 运行目录 `m`：主仓目录，用它自己的 `.env` 和 `.webdev` 作品数据。同一时间只跑一个 3000。
- 在 `m` 里启动：

```bash
cd <m>
PORT=3000 NODE_ENV=development LOCAL_COMPUTE_UNLIMITED=true \
  TSX_TSCONFIG_PATH='<d>/tsconfig.json' \
  node --env-file=.env --import tsx --watch '<d>/server/_core/index.ts'
```

- `TSX_TSCONFIG_PATH` 不能漏，否则会解析到主仓旧的 `@shared`，表现为类型或导入错乱。
- 本机开发通常 `DISABLE_AUTH=true`，可直接用 `/api/trpc/<router>` 核对；页面入口形如 `http://localhost:3000/editing?storyId=<id>`。

## 从分镜行到声音参数

- 行与镜头不是按索引对齐：用 `book-shot-${chapterId}-${moduleId}` 匹配 `body.shots[].publishingVideo.draftShotId`。真实剪辑时间线里可能有旧镜头。
- 参数（`shared/bookShotSound.ts`）都是**镜内相对帧**（30fps）：
  - `startFrame` / `endFrame`：超出售、结束不晚于开始就拒绝；
  - `intent`：音乐要求；`spokenText`：本次朗读文字；`voice`：男/女；`speed`：0.5–2 倍。
- `resolveShotSound` 从分镜的配乐方向、台词、字幕推默认起止；用户明确说的时间优先。
- 按钮必须带上**当前行当前版本里可见的文字**（包括没保存的朗读/音效输入），不要按镜号去读另一版。`VideoShotSoundContext(shotNo, { narration, sound })` 就是这条约定。
- 一个镜可以只有配音或只有配乐；用户说“只做配音”就只返回 narration。分镜明确写“无旁白”时不要凭默认塞配音。

## 流程

1. 聊天解析（`client/src/features/bookVideo/shotSoundChat.ts`）把自然语言变成每轨的 `edits`。
   - “生成第 05 镜的配乐和配音” → 两条轨；
   - “配乐从第 2 秒开始，旁白换女声” → 只改各自参数；
   - “更克制一点”这类没有音乐关键词的补充，作用到明确指定的轨或上一条轨；
   - “渲染视频”“生成视频”“改图”不属于声音，必须原样交回普通聊天。
2. 报价：`bookMedia.quoteShotSound`（每条轨一次，返回 `quoteToken`、镜内起止、金额）。报价只算本地价格，不调供应商、不写作品。
3. 展示：逐轨写清镜头、轨道、镜内秒数、音色/要求、金额和合计；没指定镜头时先讲清范围和金额。
4. 确认：用户明确说“确认提交渲染”才提交。**确认前作品数据必须零写入**（章节 `version` 不变）；旧报价不能确认，只有新草稿才让旧确认失效。
5. 生成：`timelineMedia.generateSceneAudio`（配乐）/ `generateNarrationCandidate`（配音），携带 `{ editorSessionEpoch, operationId }`；同一单重试只生成一次，不要换 operationId 重复扣费。
6. 挂轨：`bookMedia.placeShotSound`。服务端按素材回执找镜头、校验内容签名、CAS 保存，并把音轨插到真实剪辑的对应位置；配音过长用 ffmpeg atempo 适配，超过 2 倍不截词。
7. 核对：把每条轨的 `startFrame`、时长和落点写回聊天；区分“只放进本版书稿”和“同时进了当前剪辑音轨”。
8. 失败恢复：生成的素材要保留，失败只重放挂轨；卡在“已确认/已提交”时允许对未生成的轨“重新报价”，不要重启新单覆盖已成功的素材。全片订单用有限并发（同镜串行或 CAS 重试），不要一次 `Promise.all` 发几十个付费任务。

## 费用授权（硬规则）

- **没有用户对这一次声音订单的明确授权，不得调用付费供应商。** 以前对图片、视频的批准不算数。
- 报价不等于授权；“可以继续改参数”也不等于授权。授权要针对：哪一镜、哪两条轨、金额合计。
- 验证链路用隔离测试和模拟供应商（返回真实 WAV），不要把假音频写进用户真实作品。
- 真实生成后核对：金额、素材入库、两条音轨在视频页和剪辑时间线上的位置。

## 验证清单

- `pnpm check` 零错误。
- 定向测试：`server/services/bookShotSound.test.ts`（报价不生成 → 模拟供应商出 WAV → 同章挂轨 → 重试只生成一次）、`client/src/features/bookVideo/shotSoundChat.test.ts`（请求/修改/无关指令/旧草稿保留）、`editionTimeline.test.ts`（书稿时间线投影）。
- 3000 实点：分镜行按钮 → 报价卡 → 改一句参数 → 新报价 → 确认按钮；到确认前停住，问用户是否付费。
- 目视核对：音轨在镜头内的相对位置（例如“从第 2 秒进入”）与剪辑时间线上的绝对帧一致。

## 界面验证规则

按 `verify-frontend-local` 技能执行：自己开 Chrome 访问同一个 localhost:3000，用真实坐标点击，按视口判断可见，音频查 200/206 与 `currentTime` 前进，不要求用户点、刷新或截图。

## 已知坑

- 只读视图或切到别的显示模式时，声音聊天会被隐藏的分镜表拒收：明确提示“切到分镜工作稿”，不要静默丢消息。
- 剪辑时间线太短或镜头没有对应时，声音只进书稿；回执必须说清楚，不要写成“已进剪辑”。
- 供应商限流和 CAS 冲突会在全片订单里出现；状态未知时不要自动重发新单。
