# 会话看板 · 谁正在动什么

2027-01-01 已释放 · B-web 纯成片协作提示及邮箱详情本地修复。65 项回归通过，含 A-mini 跨仓契约；类型和账本通过。待测试站更新后以故事 5、6 核对 6 秒原稿和约 5 秒回传片，保留原稿及授权。

已释放 · 测试站 e306918f 已验证收件人独立剪辑。补齐原作者人物页读取显式回传成片、预览鉴权与采用确认。61 项回归通过，采用只在临时测试稿验证，未改动原作者原稿。

已释放 · B-web 受邀成片独立剪辑。测试站 68451dee 尚未更新。只读核对故事 5 → 6 的成片内容一致，均为 6 秒，授权仍有效。96 项回归、3 项跨仓、1 项隔离 MySQL 并发和撤权专项通过。待 QA 更新后在故事 6 的视频页选择「开始剪辑 → 剪辑收到的成片」，验证保存、回传、作者稿未变及撤权。保留 QA 字体与现有测试数据，勿动正式环境。

2026-12-29 已释放。codex/work-aesthetics-1229 书稿已选图色样、同版排版调整及测试（已并入方案 A 整合）。

2026-12-29 主仓镜头首帧采用、时间线引用与旧视频提示，保留原剪辑和付费确认。

2026-12-29 已释放。作品内审美学习：故事聊天后台语义抽取、共享情绪版本与测试，不涉及发布。

2026-12-29 已释放。共享情绪自然反馈：聊天解析、同范围手法调整与回归，不涉及发布。

2026-12-29 已释放。作品共享情绪意图：聊天反馈、媒介手法与 MEMORY.md 投影及测试，不涉及发布。

2026-12-28 正式双仓上线完成，释放发布窗口。网页及共享后端（Drinking-Time）线上提交 9230625a（app-release 92d810ca-3b2f-4640-b10f-c02aa27c3691，回滚基线 b4d39bec），已备份 MySQL 并应用仅扩展迁移 0046_pending_mailbox_copies（id=48，30 账号/37 故事完好），STORY_WEB_PEOPLE_ENABLED 保持关闭，/healthz、/readyz、HTTPS 跳转、bundle 200 与匿名 401 均通过。微信小程序（shiguang-jiayi-hackathon）经 PR #21 合入 origin/main e77e9a8（含 1fe0249/f5ba550，排除 QA 2b5f2c9），CI 2246/2246 绿灯；正式云环境 cloud1-d5ghzk30ve609f544 已部署 storyBooks、drinkingTimeBridge、storyDesktopAccess 且 Active + 回下载字节一致（备份在 /tmp/sg-prod-cf-backup-20261228）；客户端 0.1.1228（主包 2,062,491 B）已上传微信后台待设体验版/提审。Codex 三工作树与线上 dt-collab-qa-8efd83fa-pilot 均未触碰。

2026-12-27 codex/wechat-story-sync 测试发布候选。仅接入人物授权的单版成片保留到本人剪辑，涉及 storyMailboxNative 和独立副本仓库。仅限隔离测试站与第二测试云，网站 STORY_WEB_PEOPLE_USER_IDS 和云端严格家庭白名单均需匹配，禁止全量开放。

2026-12-27 codex/wechat-story-sync 已释放。测试站后端 4fbdbbf7、前端 77170ffc，小程序功能树 80c4221、QA 树 96b8de6。书架按真实保存时刻排序，缓存按账号隔离，模拟器两入口读回《满城》版本 6，撤回验收文字后版本 7。真机未验，旧预览码已不对应本次修改。见 [跨端交接](2026-12-26-wechat-story-sync.md)。

2026-12-27 codex/wechat-story-sync 已释放。微信 #1 与《满城》在测试站 77170ffc 完成模拟器双向文字同步，首页与人生之书共用作品列表。网页打开不再自动建空章。小程序 3 个基线失败非本次引入。真机、主动采用与撤权待验。未合入主线或发布。见 [跨端交接](2026-12-26-wechat-story-sync.md)。
2026-12-27 codex/wechat-story-sync 已释放。第二测试云原稿权限已获用户同意，待登录腾讯云控制台。扫码出码通过，原稿路由返回 INVALID_PATH。已在独立分支修复网关 404 误撤权，91 项回归通过，尚未发布此修复。见 [跨端交接](2026-12-26-wechat-story-sync.md)。

2026-12-27 codex/wechat-story-sync 测试站发布窗口已释放。测试站 9ff6826b、第二测试云 b3881f5、开发工具 890de7a。协作者字幕更新与撤回已同步到作者好友来信。待同一身份两端互改和云稿授权联调。保留旧测试服务，未动正式环境。见 [跨端交接](2026-12-26-wechat-story-sync.md)。

2026-12-27 codex/wechat-story-sync 已释放。扫码一次授权本人非受限原稿已本地完成。保留单本授权、旧凭据和独立副本。第二云环境的桥接目标待核实，未部署。见 [跨端交接](2026-12-26-wechat-story-sync.md)。

2026-12-26 codex/wechat-story-sync 已释放。本人网页稿、授权小程序原稿、视频素材、跨端已读及共创设置本地完成。网页 454 项、隔离 MySQL 5 项、小程序 2,227 项通过。待测试云隔离核实与《满城》双账号真机验收。未合入主线或发布。见 [跨端交接](2026-12-26-wechat-story-sync.md)。

2026-12-26 fix/mc-invite 已释放：好友声音试听终点、重播和再次保存回读通过，浏览器真实双账号落轨待验，未发布。

2026-12-26 fix/mc-invite 已释放：好友轨声音、字幕保留时间采用，接口及组件回归完成，待双账号浏览器验收。未发布，未回合 main。

2026-12-26 fix/mc-invite 已释放：同步 48420ee7，好友轨声音块关联授权音频，未回合 main，未发布。

2026-12-22 联合发布。以 979f3244 为基线，合入现役 0045 和微信查单恢复、退款复核。回归范围含单镜剪切指令过滤、支付数据库边界、时间轴与书稿测试依赖。只发布网站与服务端，维持公众新购关闭，不改线上数据、开关或小程序。验收记录见 /private/tmp/dt-combined-979f3244/records。

2026-12-22 18:06 拾光支付恢复服务已部署，释放发布窗口。服务器后端 bacecfce491c，数据库 0045 已验证，前端和小程序包未更换。恢复已开启，队列为空，公众新购关闭。上线前仍须核对支付隐私告知、真实新单恢复和小程序发布验收。后续部署请包含本次变更并复验生产基线。

2026-12-22 拾光重启查单和退款复核本地完成。42 项定向测试、2 项隔离 MySQL 测试、类型、迁移基线和功能账本通过。未操作线上库或公开开关。部署前见 docs/handoff/mini-payment-recovery.md。

2026-12-19 拾光单账号验收完成，发布窗口释放。网站后端 6d8d09db，前端保持 a28d657d。开发版实付 1 元，微信查单及发货确认成功，正式共享钱包只记一次 1 算力。已移除临时测试配置，重启后 ready 200，普购关闭。未发布小程序客户端。

2026-12-19 拾光支付发布窗口释放。后端 794d6187，前端保留 a28d657d。34 项专项、类型、105 卡、205 产物通过。正式站 ready 200、未签名 401、签名查单列表测试账号 unbound。getOpenId f1b58a8 云端下载一致。新购关闭，正式凭据与 1 元交易待验收。
技能入口：新会话先加载 `shiguang-local-runbook`（本地 3000 起法、证据与付费口径、已知坑）；剪辑/停留帧/情绪节奏/前端实测分别用 `video-edit-router`、`frame-region-edit`、`emotion-rhythm-context`、`verify-frontend-local`。副本在 docs/skills/。

2026-12-09 会话（DSH lead）接手「两个基础问题」：① 渲染前统一信息包（图片/视频/音乐/旁白/文字五个入口共用、报价可见、测试证明"用上"）；② 停留帧抽帧→区域识别→局部改图→视频报价端到端。范围文件预计：`shared/renderContextPack.ts`（新增）、`server/services/imagePromptDirector.ts`、`videoPromptDirector.ts`、`videoShotContext.ts`、`storySoundDirector.ts`、`storyAudioGeneration.ts`、`storyNarration.ts`、`textDraftPrompt.ts`、`shotTextTrials.ts`、报价展示相关组件、`client/src/features/storyAgent/usePausedFrameChat.tsx`、`views/PausedFrameBadge.tsx`、`server/services/frameRegionReview.ts`、`shared/frameRegionReview.ts`、`shared/frameReviewVideo.ts`。顺序：二-B → 一 → 二-A（只读诊断后停下等用户点头）。先写失败测试再改代码；不调用真实付费供应商；不提交/不推送/不部署。相关功能卡：`paused-frame-chat-reference`(working)、`chat-keyframe-region-review`(partial)、`shared-creation-emotion`(partial)，约束已读。

进行中：视频分镜表按镜头时间生成配乐、配音（2026-12-08 已打通报价→授权→真实生成→挂轨一次；剩余供应商失败分类与全片并发压测）。2026-12-08 另修：日签回信遮罩吞掉顶部导航点击（点「视频」无反应），改为遮罩让出工具栏并在点击工具栏时收起回信；1004×1652 单击实测通过，只改 DailyLetterWelcome.tsx。

2026-12-08 会话（DSH lead）接手分镜声音：`fix/story-memory-image-render-1130` / `drinking-time-render` 工作树，只动声音相关文件（`shared/bookShotSound.ts`、`server/services/bookShotSound.ts`、`client/src/features/bookVideo/{shotSoundChat,ShotSoundOrder,VideoEditionWorkspace,editionTimeline}`、`client/src/features/publishingAlbum/BookStoryboardTable.tsx`、分镜表按钮入口、`server/routers/bookMedia.ts`）。顺序：修类型错误 → 接真实分镜行按钮 → 聊天解析 → 并发与失败恢复 → 回归测试 → 3000 UI 验收到报价并停等付费授权。不提交/不推送/不部署；真实付费前必须再问用户。

2026-12-08 完成：类型检查零错误；`StoryboardMatrix` 分镜行按钮带当前行可见的朗读/音效文字（含未保存内容），并保留“只生成旁白”；修掉音乐要求混入时间短语、失败后卡在已确认、只进书稿却说成进剪辑三个问题；新增 `shotSoundChat.test.ts` 九项回归，26 项定向测试与 `pnpm check` 通过。3000 实点《满城》第 05 镜：报价 0.26 算力 → 改「配乐从第 2 秒开始，旁白换女声」重报 0.24（章节版本 139 未变）→ 用户逐单授权后真实生成一次（0.24 算力），两条音轨均从镜内第 2 秒起音，已入书稿和当前剪辑；书稿版剪辑栏实测可见 A1 旁白、A2 音乐。功能账本两卡、`docs/skills/shot-sound-order` 与用户级 `~/.dsh/skills/shot-sound-order` 已更新。未提交/未推送/未部署。

2026-12-07 仓库底图的书稿候选归位与本地细节校正已在 3000 核对。仓库来源可关联到指定图位，原照选区的免费校正另存为同图位候选。

2026-12-06 书稿 Vidu 失败卡的万相备选已完成并释放。3000 视频页仓库实点「改用万相」，核对单图、双段与保留成功分段三类报价，已有补单回到同一候选。此次实点均在报价或原回执处关闭。

2026-12-06 书稿双图视频单段补渲染已完成并释放。3000 两张原失败卡均指向同一整镜补单。复用成功段，按原单找回服务重启时丢失的万相回执，合成 960×960、10 秒候选。实点核对仓库整镜与单段的采用入口，并抽帧核对前后两段。

2026-12-06 聊天从一张候选接续整镜视频已完成并释放。3000 实点第 08 镜第 2 张后，两张图按书稿切点进入同一张 10 秒报价卡，切换三款模型后分段金额与总价对应，刷新可恢复。验收到报价。

2026-12-06 聊天引用单图去纸边、去边缘题字已完成并释放。3000 实点原图标签后发送要求，返回同尺寸本地候选；重复发送、刷新后重新引用、原镜头图位和候选状态均已核对。0 算力。

2026-12-06 书稿 Legnext 候选分批入库和后台续取已完成并释放。已在 3000 模拟 2/4 时选择入口可用，重开取到四张；原单断线及重启的回归、229 项关联测试和类型检查通过。本次验证没有提交付费任务。

2026-12-06 书稿 Legnext 原单本地候选找回已完成并释放。3000 第 08 镜第 2 张的原回执恢复两张候选，实点本图位后核对两张均可加载和插入。167 项关联测试通过。

2026-12-06 仓库视频采用与聊天引用已完成并释放。在 3000 确认 #1744 已进入第 07 镜，文章和剪辑预览均已关联。在作品副本验证了引用整段视频修改。仓库和对话采用按钮实测均与旁文一致，字号 12px、常规字重、行高 16px。48 项相关测试、类型检查和功能账本校验通过。

2026-12-06 书稿视频完成卡确认采用已完成并释放。3000 页面用作品副本点选、刷新并核对文章与同版剪辑栏，真实作品仍由作者选片。

2026-12-10 会话（`feat/mancheng-dialog-edits-new` 基于 `origin/main` / `drinking-time-chat-edit` 工作树）已完成《满城》三项聊天框语义修改对齐 main（A 93秒空档修复+承接字幕/台词+TTS免费报价；B 第8镜自然语言节奏放慢/变速/拉长；C 背景音乐单调换层次方案+报价+确认生成），原分支 `feat/mancheng-dialog-edits` 保留备份；待主线审查合入，不推送、不部署。

2026-12-10 会话（`feat/mancheng-dialog-edits-new` 基于 `origin/main` / `drinking-time-chat-edit` 工作树）已完成《满城》三项聊天框语义修改对齐 main（A 93秒空档修复+承接字幕/台词+TTS免费报价；B 第8镜自然语言节奏放慢/变速/拉长；C 背景音乐单调换层次方案+报价+确认生成），原分支 `feat/mancheng-dialog-edits` 保留备份；待主线审查合入，不推送、不部署。

> **动代码之前先读这里，动之前先登记，收工之后立刻销号。**
> 这份文件是多个 AI 会话之间唯一的实时协调点。功能账本
> （`docs/features/feature-ledger.json`）记录「产品有什么能力」，这里记录
> 「此刻有谁的手在哪个文件上」。两者不重复。

建立于 2026-08-23，起因：架构收敛会话在测量基线的 20 分钟里，另一会话
（`claude/multitrack-editor-reset`）往主仓合入了三次死代码清理，触达的正是
收敛试点的隔壁文件。双方事前都不知道对方存在。

---

## 协议（四条）

1. **开工前**：在下面「当前在场」表里加一行，写清分支／worktree、正在动哪些文件、
   预计什么时候收工。同时看一眼别人占了什么。
2. **发现重叠**：不要自己绕开，也不要"顺手帮对方改"。停下来告诉用户，由用户裁决归属。
3. **收工后**：把自己那行删掉，并在「最近落地」里加一条（提交号 + 一句话 + 触达的热点文件）。
   worktree 和分支按 `AGENTS.md` 第 4 条立刻删除。
4. **热区文件**（见下表）动之前必须先登记，哪怕只改一行。

---

## 当前在场

2027-01-01 已本地整合至 `integrate/release-20270101`（合并 `feat/story-dev-20261228` `7e398d0b` + `feat/wechat-collab-1230` `3007815b`，未 push `main`、未部署）。

2026-12-31 已合入本地 `feat/story-dev-20261228`（`ef8b4300` ← `a9f0337e`，未 push `main`、未部署）：**图片镜头强绑定（包 1）、跨关键帧场景定位（包 2）与首尾帧顺序/风险预检（包 3）**，以及 **A2 多层配乐创建面板升级（`496518b2`）**。常驻控件零净增，已清理叠层整组吞并旧图与重复音符按钮逻辑。

2026-12-30 独立测试站已升级至 `68451dee`（`dt-collab-qa-68451dee`，`127.0.0.1:3001`，Node `24.18.0`），配合 Agent A 开展第二测试云 `comfortable-takin-d5drwpd8253c4d` 联合验收（暂不进行其他部署）：隔离测试库 `drinking_time_mobile_staging_collab_1129` 已备份至 `/private/tmp/sg-qa-1230-68451dee/`（无迁移、零写入），白名单保持 `1,5184` 并继承 4 项 PM2 覆盖变量；187/187 产物校验、公网 `/healthz` & `/readyz` 200、未签名 `401`、`sendContext`/`inspectCollaboration` 只读签名冒烟均通过。回滚基线 `dt-collab-qa-3dfb3533-duet`（`qa-3dfb3533`）完整保留。正式站 `drinking-time`（PID `679497`）未触碰。**运行环境要求**：ECS 默认 `node` 为 `20.20.2`，PM2 启动必须显式指定 `--interpreter /opt/node-v24.18.0-linux-x64/bin/node`（避免 `undici@8.12.3` 启动崩溃），已写入 `docs/aliyun-deploy-runbook.md`。

2026-12-30 联合验收（对接 `A-mini` `c4ccc03`）完成并本地提交（`feat/wechat-collab-1230` / `story-send-20261230/B-web`，未合并/未推送/未发布）：修复 `wechatPeopleCollaboration.ts`（按 `peerHash`/`peerUserId` 撤权不再受 `relationId !== invitationId` 或 Web QR 影响、撤权后置核验 `409 revoke_incomplete`、修正 `alreadyRevoked`、补存 `peoplePeerSubject` 使 `pending_web_login` 登录前后 `peerSubject` 一致）、`storyMailboxHandoff.ts` / `wechatWorkspace.ts`（`revokeWebInvite` 返回 `alreadyRevoked` 与 `invite_not_found`，`createWebInvite` 省略 `null` 字段且 `mode:view` 报 `hasVideoAccess:false`）；新增跨仓真实模块契约测试 `wechatCrossRepoContract.test.ts`（3/3）并整理回复第七/九节及 A 端 4 处待修项。验证：`pnpm check` 0 错、8 组单测/跨仓契约 119/119、隔离临时 `--skip-networking` MySQL（`?socketPath=` 零警告）6/6、`pnpm feature:validate` 107 卡、`pnpm migration:verify` 47 迁移通过。零新增网页可见控件、未改 `A-mini`、无 `.webdev/` 数据。

2026-12-30 第四轮安全加固完成并本地提交（`feat/wechat-collab-1230` / `story-send-20261230/B-web`，未合并/未推送/未发布）：① `grantVersion` 启用后拒收无版本号旧 `sync`/`revoke`（`409 stale_grant_version`）；② `peopleGrantWatermarks` 增加 `grantFingerprint`，同版本不同内容返 `409 grant_version_conflict`、同内容重试幂等；③ `syncPeopleCollaboration`/`revokePeopleCollaboration` 接入进程内串行锁 + MySQL `GET_LOCK` 跨进程锁，确保并发授权/撤权收敛到最高有效操作并移除旧误撤回滚；④ `workspace.createWebInvite` 强拒绝缺 `mode`、缺 `scopeKind`、空数组范围及 `requireApproval:true`（绝不默认 `full`/`edit` 或降级）。验证：`pnpm check` 0 错、7 组单测 116/116、隔离临时 `--skip-networking` MySQL（`?socketPath=` 零警告）6/6、`pnpm feature:validate` 107 卡、`pnpm migration:verify` 47 迁移通过。零新增网页可见控件、未改 `A-mini`、无 `.webdev/` 数据。

2026-12-30 第三轮完成并本地提交（`feat/wechat-collab-1230` / `story-send-20261230/B-web`，未合并/未推送/未发布）：响应 `2026-12-30-agent-a-audit-reply.md` 补齐三项后端能力：① 新增 `workspace.createWebInvite` / `workspace.revokeWebInvite` 返回真实 HTTPS 邀请链接与撤销（支持 4 种 `scopeKind`、`edit`/`view`、`requestId` 幂等，明确拒绝 `requireApproval:true` 与独立副本，`sendContext.actions.webInviteLink` 增加 `supportsPublicApproval:false`）；② 在 `account_memory_spaces.state.peopleGrantWatermarks` 实现单调 `grantVersion` 水位防回放（不增内容 `revision`），支持 `revokeCollaboration(reason:"demoted_to_reader")`、幂等重试（`alreadyRevoked`）与 `409 stale_grant_version` 拒绝旧请求恢复权限，`inspectCollaboration` 透出 `grantVersion`/`grantState`；③ 补齐指定成片不自动泄露后续新成片 `film3At` 验证与交接文档三档视频边界说明（并反馈 `A-mini` `collaborationScope.js` 误拒 `chapter-web-<40hex>` → `chapterId:0`）。验证：`pnpm check` 0 错、7 组单测 116/116、隔离临时 `--skip-networking` MySQL 26.7.0 `storyMailbox.mysql.test.ts` 6/6、`pnpm feature:validate` 107 卡、`pnpm migration:verify` 47 迁移通过。零新增网页可见控件、未改 `A-mini`、无 `.webdev/` 数据。

2026-12-30 完成并本地提交（`feat/wechat-collab-1230` / `story-send-20261230/B-web`，基线 `daca4195`，未合并/未推送/未发布）：复用网页既有共创接通小程序「人物」「发送」「朋友的回信」。修复 `wechatPeopleCollaboration.ts` 权限变更漏洞（移除 `existingScope === "full"` 短路，`allowScopeUpdate: true` 先校验新快照再撤销旧线程/单人 handoff/pending，不误伤共用 QR 协作者、保留历史独立副本）；新增 `films` 与 `chapters_and_films` 独立授权范围（指定成片不开放文章/原素材/时间线/后续成片）；`inspectCollaboration` 支持整书列出已有网页协作者（含 `peerSubject`）。验证：`pnpm check` 0 错、`storyMailboxNative.test.ts` 15/15、6 组单测 93/93（含 `SHIGUANG_TEST_ROOT=A-mini`）、隔离临时 `--skip-networking` MySQL 26.7.0 `storyMailbox.mysql.test.ts` 6/6、`pnpm feature:validate` 107 卡、`pnpm migration:verify` 通过；独立接口交接文档见 `../2026-12-30-agent-b-api-handoff.md`。零新增网页可见控件、未改 `A-mini`、无 `.webdev/` 数据。待 A-mini 对接及双账号真机联调。

2026-12-27 已合入 `origin/main`（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未部署生产）：**视频剪辑与生成里程碑全量收敛并推送**——① **Kling 4.5 Preview 与空间/机位记忆**：北京直连 `kling-4.5-480p`/`1080p`（3–45s，默认纯 Foley 音效自动分离 `sfx` 轨，480p 实测校准 `0.40 units/s`）、两级自动空间定位（`shared/shotSpatialAnchor.ts`）、镜头空间与情绪机位记忆（`shared/shotSpatialMemory.ts` → `story.body.shotSpatialMemory` + `MEMORY.md`）、全片人物定妆自动继承与 `GPT Image 2` 串行同轴多帧生成；② **两组独立剪辑框与整片连贯有声书**：人声+字幕 ↔ 视频+音效解耦联动（`shared/timelineSpeechBinding.ts`、`shared/timelineVisualAudioSync.ts`、`shared/continuousNarrationPlan.ts`），火山直连 `seed-tts-2.0` + FFmpeg 两遍响度平滑母带（`narrationMastering.ts`）+ Whisper teacher-forced 对齐（`align-book-narration.py` / `narrationAlignment.ts`）+ 整片有声书报价/生成（`wholeFilmNarration.ts`）；③ **剪辑与生图体验修复**：倍速滑块失灵修复与向上弹出（`TimelineVideoSpeedControl.tsx`）、纯图片轨停留帧引用修复（`pausedFrameReference.ts`）、对话直达生图工作台（`sceneVisualHook.ts` / `storyChatIntentRouter.ts`）、`ImageGenerationComposer` 左右独立滚动与 `图N` 引用高亮、`matchesWorkingTimeline` 修复演进时间线误入旧只读预览、时间线操作栏删 `上移/下移` 与 `锚点/取消锚点` 改为左侧固定 `返回`（净减 1 控件，`StoryboardEditRow.tsx` 降至 `3959` 行）。**验证**：`pnpm check` 0 错、40 组变动单测全绿、`pnpm build`（含 `verify:draft-safety` 85/85）通过、`migration:verify`（46）/ `feature:validate`（105）/ `miniprogram:check`（215/215）通过。**待办**：今晚双仓统一部署前请核对并轮换测试用临时 `KLING_API_KEY`。

2026-12-27 完成（`storyId: 1226`《满城》方案 1，时间线 `v390 → v452`）：**整片有声书重配与字幕精对落地**——经用户明确确认单次调用火山直连豆包 **`seed-tts-2.0`**（`zh_male_m191_uranus_bigtts`，314 字，¥0.08 封顶报价），生成整篇连贯母带（`63.19s`，原响度起伏 `LRA 3.0 LU`），本地 FFmpeg 两遍法母带平滑（`highpass=75` + `loudnorm I=-16 TP=-1.5 LRA=7`，实测 `mean -16.7 dB` / `max -1.9 dB`，`1.0x` 原速），经 `timelineMedia.importLocalAudio` 入库为 **`assetId: 92`**（旧 `#66`–`#74`、`#76` 留在素材库保留）。通过本机 Whisper teacher-forced 逐句对齐全部 18 条 C1 字幕（`p = 0.56–0.96`），并在实测静音中点切出 **8 段 J-cut / L-cut** 平滑切片（`P1 2.00–15.67s` … `P8 77.60–96.60s`，每段 `fadeIn: 2f / fadeOut: 3f`，跨 `10.0s`/`92.0s` 视频切点无缝流动、消除旧 8–9s 死寂与 `seed-tts-1.0` vs `2.0` 音色跳变）。同时执行免费 `"音效和视频对齐"` 为存量 `sfx` 自动挂靠 `linkedShotId`。`localhost:3000/healthz` `ok`，零新增前端控件。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：**完成两组独立剪辑框（人声+字幕 ↔ 视频+音效）全链路操作与生成逻辑改造**——根治成片「人声断点与视频切点重合、字幕拉伸至视频镜边界、视频与音效脱节」问题。① **`shared/timelineAudioModel.ts`**：新增 `linkedShotId` 供独立生成音效锚定视频镜头（不触发 `buildAudioMixPlan` 视频原声静音抑制）；② **`shared/timelineSpeechBinding.ts`**：升级 1 对 N 人声↔字幕绑定、`alignSubtitlesToNarrationClip`、`resolveImplicitSpeechPartnerIds`（兼容存量未绑定数据）、`trimBoundSpeech`、`splitBoundSpeech`、`alignAndFlowSpeechTrack`（消除机械停顿跨镜连贯 J/L-cut）；③ **新建 `shared/timelineVisualAudioSync.ts`（+ 单测）**：`syncVisualLinkedAudio` 仅同步 `sfx`/`source` 及显式绑定 `ambience`（移动/修剪/拆分/删除），绝不触碰 `narration`/`dialogue`/`music`，支持视觉撤销仅还原视频绑定音轨（`restoreVisualLinkedAudioTracks`）；④ **服务端原子写回与撤销**：打通 `timelineAudioEditing.ts`、`timelineSubtitleEditing.ts`（字幕生成贴齐真实人声、保留 `markBoundNarrationStale`）、`storyVisualPersistence.ts`、`visualEditUndoJournal.ts`、`visualClipEditing.ts`、`storyTimelineEditing.ts`、`storyVisualObjectEditing.ts`；⑤ **生成逻辑与免费聊天入口**：`bookShotSound.ts` 取消强迫人声塞进单镜/截断/加速，改为允许 L-cut 跨镜并贴齐字幕、SFX 写入 `linkedShotId`；`storyAudioGeneration.ts` 为生成音效写入 `linkedShotId`；`bookVideoAudio.ts` 新增 `planContinuousBookAudioPacing`；`wholeFilmDialogueRewrite.ts`、`dialogueHookPipeline.ts`、`useDialogueHookPipeline.tsx` 对齐新口径；`soundChat.ts`、`timelineSoundChat.ts`、`useTimelineMediaController.ts` 新增免费「让人声连贯 / 人声和字幕对齐」「音效和视频对齐」指令（零新增前端控件）。**验证**：`pnpm check` 0 错误；14 组 Vitest **206/206 全绿**；`architecture-boundaries.test.ts` 25/26（热点行数全过，仅既有无关 `CollaborationReviewDialog.tsx` 3 条）；`localhost:3000/healthz` `ok`。零付费调用、零新增前端控件、未改 Story `1226` 实时库数据。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：**右侧端口全流程剩余 4 项清单全部清零！** ① **P0 Kling 4.5 时长上限放开**：删除 `useSceneVisualHook.tsx` 中过时 `wan-2.7` 10s 强截断 `useEffect`（-20 行死逻辑），并将 `useSceneVisualHook.tsx`、`creationAgent.ts#adoptVideoTake`、`sceneVisualHookPlan.ts`（视频规划路径）统一放开至 `45s`；② **P1 多帧 `GPT Image 2` 同轴串行出图 + 方图锁**：帧 N 成功后自动作为帧 N+1 的 `图1` 底座（前置失败即停免浪费算力），方图绘本自动透传 `bookSquareEdit: true`；③ **P1 自动定妆轻展示**：`shared/shotSpatialAnchor.ts#collectStoryPortraitLabels` 在 `ImageGenerationComposer.tsx` 既有空间调度区轻展示已继承角色定妆（零新增按钮）；④ **P2 实测单价校准 & `routers.storyAgent.test.ts` 全绿**：按两次北京实测（`#1784`/`#1785` 均为 `4.4 units / 11s`）将 `KLING_45_480P_CNY_PER_SEC` 校准为 `0.40` 并修复浮点进位 `1.21→1.20`；修复 `storyAgent.ts` 中 `hasRemixManifest` 与 MJ 净化器误清正常编译产物的 2 处回归。**验证**：`pnpm check` 0 错误；`routers.storyAgent.test.ts` **108/108**、`klingVideo.test.ts` **15/15**、`shotSpatialAnchor.test.ts` **5/5**，其余 9 组相关单测先前已全绿；`architecture-boundaries.test.ts` 25/26（热点全过，仅既有无关 `CollaborationReviewDialog.tsx`）；`localhost:3000/healthz` `ok`。零付费调用、零新增前端控件；仅剩提醒用户测试收尾后轮换临时 `KLING_API_KEY`。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：打通「镜头空间定位与情绪机位记忆」实时写入与自动回读闭环——新增 `shared/shotSpatialMemory.ts`（+ `shotSpatialMemory.test.ts`）按 `stableShotId` 合并持久化 `anchorSource/anchorImageId/worldStageMap/characterPlacement/emotionBeat/narrativeGoal/cameraAngle/cameraAngleRationale` 到 `story.body.shotSpatialMemory`；接入单一权威 `shared/storyMemoryDocument.ts`（`MEMORY.md` 新增「镜头空间定位与情绪机位记忆（随创作实时更新）」章节 + `storyMemoryImageContext` 返回可选 `spatialMemory`）；`sceneVisualHookPlan.ts`（规划前读记忆、规划后 CAS 写回实时刷新 `MEMORY.md`）；`storyAgent.ts`、`useSceneVisualHook.tsx`、`ImageGenerationComposer.tsx`（生图与既有空间调度区自动回读展示）。`pnpm check` 0 错误，7 组单测（65/65）全过，`architecture-boundaries.test.ts` 25/26，`localhost:3000/healthz` `ok`。零付费调用、零新增前端控件。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：落地「两级优先自动空间定位系统」——新增单一权威模块 `shared/shotSpatialAnchor.ts`（+ `shotSpatialAnchor.test.ts`）：① 用户显式指定/拖入参考素材时严格按用户素材推导（`source: "user"`，绝不叠回旧定场图）；② 未指定素材且未要求换新场景时自动回溯前序最广定场图（`source: "auto-widest"`）。已打通 `server/services/sceneVisualHookPlan.ts`（删除本文件内重复的 `selectWidestEstablishingAnchor` 副本）、`sceneVisualHook.ts`、`useSceneVisualHook.tsx`（自动预选最广定场图）及 `ImageGenerationComposer.tsx`（现有空间调度区轻展示来源与三维空间基准，零新增常驻控件）。`pnpm check` 0 错误，5 组单测（40/40）全过，`architecture-boundaries.test.ts` 25/26（热点全过，仅既有无关 `CollaborationReviewDialog.tsx`），`localhost:3000/healthz` `ok`。零付费调用、零新增前端控件。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：**第 10 镜 `#1785`（`take-1785.mp4`，Kling 4.5 `480p · 11s`）已采用上时间线并完成自动音画分离**（`adoptVideoTake`：`primaryReplaced: true`，`audioSeparation: separated`，`sfx` 轨落入 `assetId: 91` / `330` 帧 / `11.0s`）。已梳理右侧端口跑通其他镜头的 6 项缺失清单（P0–P2），待用户确认推进顺序。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：**第 10 镜终版 Kling 4.5 Preview（`kling-4.5-preview`）`#2794 → #2796` 一次成片大成功！** `takeId: #1785`、`taskId: 965873501431796046`、`promptLen: 4903`（含 `3D stage & 180° axis lock` + `Medium lock` + `Native Audio Foley-only`），耗时 3m29s 落盘 `take-1785.mp4`（`640×640`，`24fps`，`11.04s`，`9.2MB`，AAC 44.1kHz stereo `mean -27.2 dB` / `max -9.6 dB`）。实看实听：**全程稳在城外同侧向前推镜，零越轴、零翻墙、零内外翻转、零串衣、城头始终严格 2 名 `#2431` 伪军（无多余人物跳出）**，重檐城楼右后方稳定承接 `#2755`/`#2794`，绳索垂放步枪捆物理力学自然，原生音轨为纯 Foley 环境音（风旗/绳索摩擦/木托轻碰，无人声/无旁白/无 BGM）。**官方账单再次实扣 `4.4 units` / `11s`（`0.40 units/s`）**。待用户审片决定是否采用上轨、执行音画分离进 `sfx` 轨或升出 `1080p`；提醒测试完毕后轮换临时 `KLING_API_KEY`。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：按用户确认选项 1（`gpt-image-2 medium`，`1024×1024`，`¥0.43`）完成 `#2795` 城头伪军帽型/装束精修，生成 **`#2796`**（`SH10` / `manual-sh09-mxy8q6tn-q8orq6`）。城垛上方 2 名放绳守军全部精准换回 `#2431` 青灰绿宽檐圆顶盔式帽（带顶钮与棕色皮帽带）+ 立领制服 + 棕色皮背带，墙脚 3 名我军灰军装与白旗/城楼/步枪捆/右下 2 捆步枪分毫未变。**第 10 镜终版低仰双帧 `#2794 → #2796` 已就绪**，待用户确认是否跑 Kling 4.5 Preview。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：按用户确认方案 A（`gpt-image-2 medium`，`1024×1024`，`¥0.43 × 2 = ¥0.86`）锚定 **09 镜最广定场图 `#2755`** 与情绪驱动低角度仰拍串行生成第 10 镜新首尾帧——**`#2794`**（城外低仰广角：100% 承接 `#2755` 城门/重檐城楼/左侧折角城墙与担架，炮火骤歇天空转暖赭余烟，左上方西北城角高举白旗，前景我军停火仰望）→ **`#2795`**（同城外侧推近至西北城角墙脚仰拍：白旗斜插左角垛、右后方带出重檐城楼、中央绳索垂放步枪捆、墙脚 3 名灰军装战士接应且脚旁已靠放 2 捆步枪）。均归属 `SH10` / `manual-sh09-mxy8q6tn-q8orq6`；如实 noted `#2795` 城头 2 名放绳守军帽型略偏软帽（待用户决定是否花 `¥0.43` 局部修回 `#2431` 宽檐圆顶盔式帽或直接测 Kling 4.5）。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：升级 `UNIVERSAL_WORLD_SPACE_AND_AXIS_CONTRACT` 与 `sceneVisualHookPlan.ts`——新增 `selectWidestEstablishingAnchor`（规划前自动检索同场景/前序最广定场图并附图给视觉规划 LLM 锁死双方全局坐标，避免脱离前镜另造新景）及每帧 `cameraAngleRationale`（明确要求机位仰/平/俯由情绪与叙事共情主体推导，禁止默认 45° 上帝俯视角），补充 `sceneVisualHookPlan.test.ts`。零付费调用、零新增前端控件；待用户确认基于 `#2755`（09 镜最广定场图）+ 情绪驱动低仰机位的第 10 镜重绘报价。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：按用户确认方案 1（`gpt-image-2 medium`，`1024×1024`，`¥0.43 × 2 = ¥0.86`）串行锁轴重绘第 10 镜「西北城角（90° 双墙交汇 + 城内/城外严格分离 + 城外同侧不越轴）」新首尾帧——**`#2792`**（帧 1：城角 2 名伪军斜探白旗、右上城内青瓦屋舍与宽马道、左下 10–12m 城外高墙脚下我军灰军装战士/担架）→ **`#2793`**（帧 2：严格锁定 `#2792` 同一三维城角与机位轴线，白旗斜插角垛、同一批 2 名伪军垂直放绳垂降木托步枪捆、左下 3 名我军靠近墙脚伸手接枪）。**零越轴、零内外翻转、零串衣、满幅无边框**，均归属 `SH10` / `manual-sh09-mxy8q6tn-q8orq6`。待用户审图确认后重测 Kling 4.5 Preview。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：固化「全镜唯一三维空间平面图 (`worldStageMap`) + 城角 90° 双墙/内外双侧分区 + 跨帧 180° 摄影轴线锁」系统级契约——`shared/shotSceneDirection.ts` 新增 `UNIVERSAL_WORLD_SPACE_AND_AXIS_CONTRACT` 与 `CORNER_OR_MULTI_WALL_RE` 城角双墙自动规则；`server/services/sceneVisualHookPlan.ts` 在 `proposeSceneVisualPlan` 前置注入 `worldStageMap` 并于 `proposeSceneVideoPlan` 强制校验 180° 越轴（越轴禁 `start_end`，改用 `cut_on_action` + `single_start`）；`server/services/videoPromptEngineering.ts` 为 Kling 4.5 新增 `buildKlingStageAxisGuard`。`pnpm check` 0 错误，5 组定向单测（69/69）全过，`localhost:3000/healthz` `ok`；零付费调用、零新增前端控件。待用户确认第 10 镜「西北城角（西墙+北墙 90° 交汇 + 城外同侧不越轴）」重绘报价。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：**首个 Kling 4.5 Preview（`kling-4.5-preview`）北京直连实测一次成功！** 第 10 镜（`manual-sh09-mxy8q6tn-q8orq6`）以 **`#2789` → `#2790`** 提交 `kling-4.5-480p`（`480p · 11s`，`takeId: #1784`，`taskId: 965857867239016478`，`promptLen: 4236`）。落盘 `take-1784.mp4`（`640×640`，`24fps`，`11.04s`，`9.9MB`，AAC 44.1kHz stereo `mean -29.6 dB` / `max -3.8 dB`）；实看实听：白旗→翻垛→垂绳放枪长镜头过渡丝滑、伪军宽檐圆顶盔式帽/棕色背带 vs 我军灰军装全程零串衣（仅 `00:04` 过渡处短暂出现第 3 名伪军）、2D 手绘墨线稳定、原生音轨为纯 Foley 环境音（风旗/绳索/木托轻碰，无人声/无旁白/无 BGM）。**真实官方账单：`billing: [{ charge_type: "unit", amount: "4.4", package_type: "video" }]`，即 `480p` 实扣 `0.40 units/s`（低于原保守预估 `¥0.48/s`）**。待用户审片决定是否采用上轨/分离音效或重出 `1080p`，测试后需替换临时 `KLING_API_KEY`。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：① 根因修复全故事/全模型「人物身份与空间分区定位」及 `visualAssets.portraitVersionId` 定妆图继承（`server/services/characterContinuity.ts`、`shared/shotSceneDirection.ts`、`server/services/sceneVisualHookPlan.ts`、`server/routers/storyAgent.ts`），并修复 `保留这个视角` 被 `highAngleDownward` 误触发 `recomposeRequired`；② 按用户确认方案 2（`gpt-image-2 medium`，`1024×1024`，`¥0.43 × 3 = ¥1.29`）完成第 10 镜 3 张图返工——**`#2789`**（基于 `#2788` 白旗起势）、**`#2790`**（基于 `#2787` 墙侧俯视放枪）、**`#2791`**（基于 `#2782` 墙下仰视接枪）。均命中自动定妆挂载（`promptHasAutoPortrait: true`），城墙上方 2 名守军全部换穿 `#2431` 伪军宽檐圆顶盔式帽+青灰绿立领制服+棕色皮背带，城墙高度统一加高，城下我军灰军装与原构图/白旗/步枪捆完整保留；全归属 `SH10` / `manual-sh09-mxy8q6tn-q8orq6`。零新增前端控件，待用户确认发起 **Kling 4.5 Preview** 首次实测。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：第 10 镜《满城》关键帧已齐备——**`#2788` (`gpt-image-2 high`, ¥1.43)** 在 `#2754` 前景左侧城垛补出泛灰旧白布白旗（`1024×1024`，满幅无边框），与 **`#2787` (`gpt-image-2 high`, ¥1.43)** 垂绳放枪捆形成电影级首尾帧衔接；均归属 `manual-sh09-mxy8q6tn-q8orq6`。模型分流（`COMPLEX_PHYSICS_OR_SPATIAL_RE`）与 MJ 去数值/否定词裁剪已验证。待用户确认发起 **Kling 4.5 Preview** 首次实测。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：① 将「物理动作力学 (`actionMechanics`) + 焦距景深 (`focalLength`) + 镜头运动 (`cameraMotion`)」沉淀进通用契约 `shared/shotSceneDirection.ts#UNIVERSAL_DIRECTOR_MECHANICS_CONTRACT` 与 `server/services/sceneVisualHookPlan.ts`（`proposeSceneVisualPlan` + `proposeSceneVideoPlan`），修复 `KEEP_PERSPECTIVE_RE` 误触 `recomposeRequired`；② 完成 **对照方案 C** 第 10 镜第 2 张（垂绳放枪）三模型横评（合计 ¥2.54，全部 `1024×1024` 归属第 10 镜 `manual-sh09-mxy8q6tn-q8orq6`）：**`#2787` (`gpt-image-2 high`, ¥1.43)** 与 `#2754`/`#2755` 同源且物理/焦距/高差/无边框全满分；**`#2782` (`gpt-image-2 medium`, ¥0.43)** 力学正确仅右侧带了担架；**`#2783`–`#2786` (`midjourney-v7`, ¥0.68)** 画风对但物理力学全崩。零新增前端控件。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：① `shared/storyCreativeMemory.ts` 新增跨故事通用的脏记忆拦截（`isSingleTakeExecutionTurn` 拦截单镜视频执行指令、`isReusableLightingDecision` 过滤“保持林间步道的光线”等无光学特征的旧场景绑定并在读取侧自动过滤历史脏数据）；② `bookPicturePrompt.ts` 补齐单行拍扁元指令剥离、`storyAgent.ts` 基于原始指令调用净化器；③ 按用户确认执行 **1 次**纯净 MJ v7 实测（`legnext:69af783b-d7eb-4a36-93f8-101fd2007c89`，`1.36 算力` ≈ ¥0.68），`meta.prompt` 819 字零污染，返回 4 张 `1024×1024`（`#2778`–`#2781`，全部归属第 10 镜 `manual-sh09-mxy8q6tn-q8orq6`），画风/年代/装束/1:1 与全片完全一致（零科幻/零写实/零双拼）。零新增前端控件。

2026-12-27 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：修复第 10 镜「进入规划」无响应（`useSceneVisualHook.tsx`/`StoryAgentChat.tsx`/`ShotChatInspector.tsx`：显式 `stableShotId` 优先防帧号取整覆盖、自动滚动、`规划中…` 反馈、规划完自动打开生图工作台并填充 `plannedFrames`）；同步根治 MJ `#2770` 科幻机甲双拼/`#2774` 现代写实女孩两大问题——① 移除 `useSceneVisualHook.tsx` 误传的 `draftImageId`（恢复 `useStoryImage`/`compactStoryImage`/`--sref #2284`/禁用 `Source observations`）；② 升级 `characterContinuity.ts`（打破 `.slice(0,3)` 截断，合并 `visualAssets` `fixedFacts`，新增 `resolveStoryWorldContinuity` / `formatStoryWorldContinuityBlock` / `midjourneyEraNegativeTerms`），为 **所有图像模型（MJ / GPT Image 2 / FLUX Kontext）** 默认继承时代、场景与确认人物装束（除非用户显式切换新人物/新场景）；③ 在 `bookPicturePrompt.ts` 新增 `sanitizeMidjourneyVisualPrompt` 并强化 `bookMjFramePrompt`（默认加 `split screen, diptych, collage` 与时代反漂移 `--no`），`renderGate.ts` 在 `isMidjourney` 下跳过 `Source observations` 与指令式空间覆写句。零付费调用、零新增前端控件。

2026-12-26 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：完成生图与 Kling 4.5 视频全链路信息重连审计与修复——生图侧：`rerender.ts`/`storyAgent.ts` 修复 GPT Image `remixEdit` 与无参考图直出丢弃 `explicitInstruction`、放行无参考图 GPT Image `renderReferences: {imageIds:[],assets:{}}`、`remixEdit` 路径补齐锁定美术体系/配方契约（`artSystemPrompt` / `lockedAssets.promptContract`）；视频侧：`videoPromptEngineering.ts` 新增 `adaptApprovedPromptForKling45`（共享 Medium lock、Timing、空间关系守卫与仅 Foley 原生音约束），`videoTimelineCues.ts` 扩展 `nativeAudioFoleyOnly` 禁用“沿用已有配乐/朗读台词”，`videoJobs.ts` 让 `ShotVideoComposer`（`directorPromptApproved: true`）与自动路径统一走 Kling 4.5 适配，`sceneVisualHookPlan.ts` 为 Kling 4.5 补充单段长镜头与物理音效提示。零付费调用、零新增前端控件（保持 `ShotVideoComposer.tsx` 净减 1 按钮）。

2026-12-26 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：修复分镜多帧生图 4 项根因（`storyboardImageTask.ts` 多帧落库剥离 `:frame-N`；`storyCreativeMemory.ts`/`storyAgent.ts` 1:1 比例与参考图尺寸继承 + GPT Image `remixEdit` 保留 `autoSpatialBlock`；`useShotImageRender.tsx`/`rerender.ts`/`CreationEditorContext.tsx`/`StoryboardPanel.tsx`/`StoryboardReviewBoard.tsx` 放开模型切换与完整转发 `gptImageQuality`/`remixEdit`/`referenceUrls`；`imageGenerationDraft.ts` 过滤系统元数据避免污染历史、`shotSceneDirection.ts` 补齐多图视角分工与前景交互）。5 组回归单测 129/129 全过，`architecture-boundaries.test.ts` 25/26 通过（热点行数基线全过），零付费调用、零新增前端控件。

2026-12-26 完成（`feat/video-edit-gen-20261225` / `drinking-time-video-20261225`，未提交/未推送/未部署）：接入 Kling 4.5 Preview 官方直连视频生成（默认国内北京站 `https://api-beijing.klingai.com`，可选 `KLING_BASE_URL`），新增 `kling-4.5-480p` / `kling-4.5-1080p` 两个显式档位（保持 `economy` 默认，`ShotVideoComposer.tsx` 由 2 按钮改为 1 `<select>` 净减 1 按钮）；新增 `server/services/klingVideo.ts` 与 `klingVideo.test.ts`，更新 `shared/{videoAsset,shotDirector,videoModelCapabilities,renderProfiles,shotVideoCameraPlan}`、`server/_core/env.ts`、`server/services/{render/types,render/routing,videoGen,videoJobs,shotVideoSequence,sceneVisualHookPlan}`、`server/routers/{creationAgent,storyAgent}` 与 `client/src/features/storyAgent/{useSceneVisualHook.tsx,views/shotVideoDraft.ts,views/ShotVideoComposer.tsx}`；`tsc --noEmit` 0 错误，7 组定向单测（98 项）全过，`architecture-boundaries.test.ts` 25/26 通过（仅既有无关 `CollaborationReviewDialog.tsx` 3 条未缩窄 `invalidate`）；零付费调用。

2026-12-21 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：补齐对话台词语义自动定位（`semantic-locate` + `targetShotIds` + `locationReason` + 读取实时选中 C1 字幕且区分显式焦点与默认首帧）、扩展触发词（含 `文字`/`承前启后`）、`sessionStorage` 草稿持久化防刷新/HMR 丢失，并按真实 C1 字幕跨度计算可说时长（第 11 镜从误估 5s 修正为 15s）；`tsc --noEmit` 0 错误，3 组定向单测（24 项）全过，3000 无干扰实测不选镜直接粘贴两句原话均准确命中第 11 镜并原地生成「克制纪实」「温情口语」2 套方案（未点采纳、未改库），零新增常驻控件。

2026-12-21 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：将对话台词润色管线升级为通用的「感受/主题方向→自动锚定片段→诊断并生成2套自然台词方案→追问迭代→均衡同步C1字幕（含清理多余尾句与初始化缺省）→全镜头旁白报价确认挂轨」：`dialogueHookPipeline.ts` 扩展感受/过渡意图识别、追问判定、方案切换与 `distributeDialogueAcrossCues`；`wholeFilmDialogueRewrite.ts` 新增 `resolveDialogueRewriteScope` 并接入实际 C1 字幕、情绪弧线与画面描述生成 `diagnosis` + 2 套方案且守住非焦点镜头不被误改；`storyAgent.ts` 扩展可选 `focus` 与 `conversationContext`；`useDialogueHookPipeline.tsx` / `DialogueHookTodoCard.tsx` / `StoryAgentChat.tsx` 打通追问迭代、方案胶囊切换与非 `book-shot` 旁白回落报价挂轨；`tsc --noEmit` 0 错误，5 组定向单测（65 项）全过，热点行数基线通过，3000 零付费健康检查 200 正常无编译报错，零新增常驻按钮。（`architecture-boundaries.test.ts` 另有既有无关 `CollaborationReviewDialog.tsx` 3 条未缩窄 invalidate 报错，未动。）

2026-12-20 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：修复 V2 独立子片段（如 `camera-seg:1/2`）下移到 V1 后因 V1 漏投影 `StoryboardOwnedVideoClipBlock` 而不可见的问题，并在 `shared/timelineLayout.ts` 新增 `effectiveItemVisualLayer`、`shared/visualClipModel.ts` 在全部独立片段收敛到同一图层时同步更新 `item.visualLayer`、`StoryboardEditRow.tsx` 对称投影 V1 `StoryboardOwnedVideoClipBlock`；`tsc --noEmit` 0 错误，4 组定向单测（57 项）全过，热点行数基线通过（`StoryboardEditRow.tsx` 3974 ≤ 3992），3000 零付费浏览器实测原第 09 镜（删旧 08 后现编号 `08`）两段已完整恢复显示在 V1 轨（无重复底座块，数据未丢失），零新增控件。（`architecture-boundaries.test.ts` 另有既有无关 `CollaborationReviewDialog.tsx` 3 条未缩窄 invalidate 报错，未动。）

2026-12-20 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：将 `book-pacing:*` 统一定义为「主视频内部节奏表，非独立可编辑视觉对象」（单一权威入口 `shared/bookVideoPacing.ts` 的 `BOOK_PACING_CLIP_ID_PREFIX` / `isBookPacingVisualClip`），在 `visualClipModel.ts` 投影与移动、`StoryboardVisualLayerRow.tsx`、`StoryboardEditRow.tsx`、`EditingNleWorkspace.tsx` 统一按 `story-shot` 处理（解除对点击/选中/拖移/右键与整镜删除的拦截），并补齐真正独立 V1 `owned-video-clip` 单选 `aria-selected` 与边框高亮；`tsc --noEmit` 0 错误，5 组定向单测（68 项）全过，热点行数基线通过（`EditingNleWorkspace.tsx` 3011 ≤ 3014、`StoryboardEditRow.tsx` 3952 ≤ 3992），3000 零付费浏览器实测第 08 镜可直接选中与显示 `删除`、右键含 `删掉 08`、V2 第 09 镜两段 `09` 不受影响，零新增控件。（`architecture-boundaries.test.ts` 另有既有无关 `CollaborationReviewDialog.tsx` 3 条未缩窄 invalidate 报错，未动。）

2026-12-20 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：统一 V2+ 多段视频子片段底部角标为所属镜头号（如第 09 镜两段均显示 `09`，悬停 `title` 与 `aria-label` 保留 `09 · 段1` / `09 · 段2` 且不重复 `09 · 09`）；触达 `StoryboardOwnedVideoClipBlock.tsx` 与新增 `StoryboardOwnedVideoClipBlock.test.tsx`，`tsc --noEmit` 0 错误，2 组单测 10 项全过，3000 零付费浏览器实测通过，零新增控件。

2026-12-20 进行中（`feat/ui-design-20261220` / `drinking-time-ui-20261220`，基线 `80e30507`）：只改剪辑时间轴的视觉样式，使其更简洁——轨道标签 V/C/A/弧 与选中镜头徽标去掉彩色底块，改为统一的灰绿色小字。触及 `creationEditor/timelineMedia/{SubtitleTrackRow,AudioTrackRow}.tsx`、`creationEditor/views/{StoryboardEditRow,StoryboardVisualLayerRow,TimelineContextActionBar,TimelineEmotionArcRow}.tsx`，每处仅改 className；另把时间刻度行与情绪曲线行合成一行（`StoryboardTimelineRuler.tsx`、`TimelineEmotionArcRow.tsx` 的网格定位、高度与阶段标签位置）。未改 `server/`、`shared/`、状态逻辑与 `data-testid`；零付费调用；未 push、未合并、未部署。交接文档 `docs/handoff/2026-12-20-timeline-minimal-style.md`。



2026-12-20 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：修复多段视频子片段（如第 09 镜 V13/V14）在时间轴上相互覆盖丢失位置的问题：`shotVideoSequence.ts` 与 `videoAssets.ts` 持久化并回溯解析 `sequenceSegmentIndex` / `sequenceOffsetSec`；`visualClipEditing.ts` 与 `creationAgent.ts` 将同序列分段写入独立 `visualClips`（`camera-seg:1` 0s、`camera-seg:2` 5s）并在首次切入时迁移旧 `primaryVideoEdit` 兄弟段，采用整段拼接成片时自动切回单主视频；`storyMaterials.ts` 支持 `currentVideo` 从 `visualClips` 读出；`MaterialWarehousePanel.tsx` 区分段号与放入状态；`StoryboardVisualLayerRow.tsx` 在 V2+ `visualClipsReplacePrimary` 时隐藏重复底座块；`tsc --noEmit` 0 错误，5 组单测 78 项全过，零新增按钮。

2026-12-20 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：修复第 09 镜视频 V13/V14 无法放入时间轴与无法直接拖拽的问题：① `visualClipEditing.ts` 的 `promoteAdoptedTakeToPrimary` 在无 `primaryVideoEdit` 时也按无碰撞空间规则写入主视频并扩展时长；② `creationAgent.ts` 的 `reuseVideoTake` 同步写入 `primaryVideoEdit`；③ `storyMaterials.ts` 避免跨镜 `referencedImageId` 误判本镜新视频为 stale；④ `WarehouseShotGroups.tsx` 与 `MaterialWarehousePanel.tsx` 支持直接拖拽且「放入第 XX 镜」传完整视频时长；⑤ `useSceneVisualHook.tsx` 在已有更晚可用成片时自愈旧失败态（2155 字）；`tsc --noEmit` 0 错误，6 个测试文件 85 项全过，零新增按钮。

2026-12-20 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：修复 `Vidu 经济模式` 单首帧在旧路径 `/vidu/ent/v2/img2video` 404 后回落 `/302/v2/video/create`（仍内部转发已下线路径导致 404/502）的问题；`videoTransition302.ts` 新增 `WAVESPEED_VIDU_I2V_PATH`（`/ws/api/v3/vidu/image-to-video-q2-turbo`）、`buildWavespeedViduSingleBody` 与 `submitWavespeedViduSingleVideo` 并抽共用 `postWavespeedViduTask`，`videoGen.ts` 补齐轮询路由，`videoJobs.ts` 切到 WaveSpeed 单图通道并清理 3 个无用导入；6 个测试文件 153 项全过，零新增按钮。

2026-12-20 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：建立视频模型能力契约（`shared/videoModelCapabilities.ts`）与 AI 语义精炼器（`server/services/videoPromptCondense.ts`），过滤生图覆写词并改为句/词边界安全收口；对齐制作台与规划器真实模型上限（Vidu Q2 单次最多 2 图、单段最长 8s、总提示词 ≤ 2000 字），零新增按钮；`tsc --noEmit` 0 错误，8 个单测文件 70 项全过，3000 热重启正常（未产生付费调用、未 push main、未部署）。

2026-12-19 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：构建共享空间 AI 机位导演与多段镜头视频管线（`shared/shotVideoCameraPlan.ts`、`sceneVisualHookPlan.ts`、`shotVideoSequence.ts`、`videoJobs.ts`、`creationAgent.ts`、`shotVideoDraft.ts`、`ShotVideoComposer.tsx`、`useSceneVisualHook.tsx`、`sceneVisualHook.ts`），确保全部关键帧（含中间帧）真实入模、解耦物体/相机运动并支持 `ffmpeg` 自动拼接上 V2 轨（零新增按钮）；`tsc --noEmit` 0 错误，8 个单测文件 70 项全过（含真实 ffmpeg 拼接测试），3000 零付费浏览器实测通过（未产生付费调用、未 push main、未部署）。

2026-12-19 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：修复 `Vidu 经济模式` 在 302.ai 旧路径 `/vidu/ent/v2/img2video` 返回 404 导致无法提交的问题（`videoTransition302.ts` 提取共用 `uploadDataUrlIfNeeded` 并新增 `submitWavespeedViduShotVideo`，`videoGen.ts` 补齐 WaveSpeed 轮询路由，`videoJobs.ts` 在 404 `not_submitted` 后自动改走 302 现役 Vidu Q2 通道：首尾帧走 `/ws/api/v3/vidu/start-end-to-video-q2-turbo`，单首帧走 `/302/v2/video/create` `viduq2-turbo`，并修复非 `isCurrent` 尾帧被 `videoReferenceAsset` 静音丢弃的问题）；`tsc --noEmit` 0 错误，5 个测试文件 150 项全过，3000 热重启正常（未换模型、未 push main、未部署）。

2026-12-19 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：修复点击重试时因未带 `rerenderRequestId` 命中已释放账单 `billingOp #440` 而反复回放旧失败 `Take #1771`（2155 字）的问题（`useSceneVisualHook.tsx` 每次显式确认附带新 `rerenderRequestId` 并立刻抛出 `failed`/`unfollowable` 报错；保留后端 `billingOperation` 幂等不变量）；`tsc --noEmit` 0 错误，3 个测试文件 53 项全过，3000 热重启正常（未换模型、未付费、未 push main、未部署）。

2026-12-19 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：修复 `economy` / `wan-2.7` 在 `submitRender` 拼入 `VIDEO_ELEMENT_RULE`（155 字）后触发 `2155 > 2000` 拒单的 bug（`server/services/videoJobs.ts` 预留规则前缀空间并加回归单测）；`tsc --noEmit` 0 错误，3 个测试文件 91 项全过，3000 热重启正常（未换模型、未付费、未 push main、未部署）。

2026-12-19 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：修复点击「确认费用并生成视频」无响应问题（制作台透传并展示错误与提交中状态、自动提升候选首帧为当前图或新建正确引用的 V2 镜头、修正 Wan 2.7 预占计价与 2000 字上限并透传 `end_image` 首尾帧）；`tsc --noEmit` 0 错误，5 个单测文件 38 项全过，3000 热重启正常（未换模型、未产生付费调用、未 push main、未部署）。

2026-12-19 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：视频制作台支持中文直接编辑与「AI 重新推导整理」自动同步英文底层提示词（默认折叠，后端补齐 `durationSec` 可选入参）；左侧聊天卡片 `SceneVisualHookTodoCard.tsx` 精简为纯粹 4 步可点击 Todo 清单并同步清理 `useSceneVisualHook.tsx` 中已下线的死代码与未使用导入；`tsc --noEmit` 0 错误，定向单测全过，3000 零付费浏览器实测通过（未 push main、未部署）。

2026-12-19 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：新建宽屏双栏「镜头视频制作台」`ShotVideoComposer.tsx` 并配套 `shotVideoDraft.ts`，将左侧聊天卡片 `SceneVisualHookTodoCard.tsx` 瘦身 458 行（删除内联视频表单、预览与衔接控件，改为单一「打开视频制作台」入口），并修复 `extractImageFrameDescription` 剥离服务端前导词与覆写态历史头；`tsc --noEmit` 0 错误，33 项定向单测全过，3000 零付费浏览器实测双栏方图网格（126.5×126.5）、槽位指派与动态报价通过（未 push main、未部署）。

2026-12-19 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：将「人物-物体关联动作 + 朝向 + 真实物理距离与高差 + 主体人数/构图边界」四维确认流程固化为全站所有故事通用的单一权威契约（`shared/shotSceneDirection.ts`、`shared/visualEditUnderstanding.ts`、`server/services/imagePromptDirector.ts`、`server/services/shotSceneReading.ts`、`server/services/sceneVisualHookPlan.ts`、`ImageGenerationComposer.tsx`），并在未确认调度时自动展开弹窗确认栏（零新增按钮）；`tsc --noEmit` 0 错误，40 项定向单测全过，3000 热重启成功（未 push main、未部署）。

2026-12-19 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：将人-物空间调度升级为四维逐帧解算（朝向 · 物理距离与高差比例 · 群像/动作重构 · 显式排除），消除 `remixEdit` 底图构图锁定与 `Shot type: 中` 矛盾，并在 `shotSceneReading.ts` 补齐 `distance` 核对（`shared/shotSceneDirection.ts`、`imageGenerationDraft.ts`、`ImageGenerationComposer.tsx`、`server/routers/storyAgent.ts`、`server/services/shotSceneReading.ts`）；`tsc --noEmit` 0 错误，53 项定向单测全过，3000 零付费浏览器实测第 1/2 帧切换动态精准匹配（未 push main、未部署）。

2026-12-19 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：生图弹窗支持 1–4 张分帧草稿按镜头/候选自动保存与刷新恢复（`localStorage` + `cancel`/`beforeunload`/`submit` 全时机落盘，空编辑不覆盖旧草稿），并彻底消除重开弹窗时「历史修改要求/时间轴/朝向约束」提示词套娃（`shared/storyArcTimeline.ts`、`imageGenerationDraft.ts`、`ImageGenerationComposer.tsx`、`sceneVisualHook.ts`、`useSceneVisualHook.tsx`）；`tsc --noEmit` 0 错误，23 项定向单测全过，3000 零付费浏览器实测取消与整页刷新双恢复通过（未 push main、未部署）。

2026-12-19 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：同镜多图分帧改为并行渲染（`Promise.allSettled`），按帧实时显示进展并增量回写候选；后端任务锁按 `multiFrameSlot` 隔离（不影响 `generatedImages.shotIdentity`），并打通 `useSceneVisualHook.tsx` 与 `useShotImageRender.tsx` → `StoryboardReviewBoard.tsx`（5598 ≤ 5632）→ `StoryboardPanel.tsx` → `CreationEditorContext.tsx`（4319 ≤ 4329）→ `rerender.ts` 双链路；`tsc --noEmit` 0 错误，21 项定向单测全过，3000 热重启成功（未 push main、未部署）。

2026-12-19 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：强化人-物空间关系与朝向分析（`shared/shotSceneDirection.ts`、`shared/bookFrameBlocking.ts`、`shared/storyArcTimeline.ts`），并在生图弹窗（`ImageGenerationComposer.tsx`、`imageGenerationDraft.ts`）、生图网关/场景分析（`shotSceneReading.ts`、`server/routers/storyAgent.ts`、`renderGate.ts`）与视频规划/上下文（`sceneVisualHookPlan.ts`、`videoShotContext.ts`）全链路打通防背对朝向约束；`tsc --noEmit` 0 错误，69 项定向单测全过，3000 零付费实测通过（未 push main、未部署）。

2026-12-19 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：生图弹窗支持 1–4 张同镜分帧描述与逐张报价（`ImageGenerationComposer.tsx`、`InlineImagePrompt.tsx`、`imageGenerationDraft.ts`、`useSceneVisualHook.tsx`、`useShotImageRender.tsx`），并将本镜全部图片的用户描述统一收敛（`shared/storyArcTimeline.ts`）注入视频分析与渲染链路（`sceneVisualHookPlan.ts`、`server/routers/storyAgent.ts`、`videoShotContext.ts`、`videoJobs.ts`）；`tsc --noEmit` 0 错误，32 项定向单测全过，3000 零付费实测通过（未 push main、未部署）。

2026-12-19 完成（`feat/render-continue-20261219` / `drinking-time-render-20261219`）：已打通时间轴台词/情绪/意图起伏曲带（`shared/storyArcTimeline.ts` + `TimelineEmotionArcRow.tsx`），并在改图弹窗（`ImageGenerationComposer.tsx`）与视频规划/生成链路（`sceneVisualHookPlan.ts`、`useSceneVisualHook.tsx`、`videoShotContext.ts`、`videoJobs.ts`）注入重叠台词、情绪节点趋势与节奏指引；`StoryboardReviewBoard.tsx` 净减 34 行（5597 ≤ 5632 基线），`tsc --noEmit` 0 错误，定向单测全过，3000 零付费实测通过（未 push main、未部署）。

2026-12-07 书稿确认采用时按字幕节奏匹配视频已在 3000 核验。05 #1731 的第 5 秒源切点移到第 2 句的 6.633 秒，06 #1735 按 ffprobe 的 5.367 秒素材匹配 9 秒镜长。剪辑 API 和书页 API 均读到相同分段与速度。代码、定向测试及功能账本已完成，本地未提交。

2026-12-07 书稿视频对话中断恢复已在 3000 核对。实播 14 秒显色候选，刷新后保留原单；原消息恢复同景特写的 8+8 秒报价，其他队列项保留。

































2026-12-01 `fix/story-memory-image-render-1130` 核对书页 302 原回执，修复书页图片提交时无法关闭和状态查询频繁中断，范围为出图弹窗、原单查询及测试。


2026-11-13 chat 01a1d3cc 邮箱局部共享及界面对话已合本地main b569edfa（含a120499a），释放合入窗口：四个重叠文件三方合成，96个非重叠未提交文件逐字节保留；148组合回归、类型/构建/102卡/43迁移通过，主仓仅3000运行。4820工作树和分支已删除。原生8336555独立树保留，另一小程序会话仍在使用开发工具；默认关闭，未部署/上传/真实扫码。当前浏览器连接无可操作网页标签，UI实点未验收。QA docs/qa/2026-11-13-mailbox-selected-sharing.md；备份/tmp/mailbox-main-integration-20261113。


2026-11-13 chat 01a1d3cc 界面感知与对话操作：codex/chat-ui-actions / 4820代码树，新增shared工作区上下文/能力契约、服务端界面助手与邮箱动作、客户端对话桥；触及EditingStudioPage、StoryAgentContext、StoryAgentChat、types/storyAgentPersistence（界面指令不生成空故事）、StoryMailbox、ChapterWriting被动保存状态、writingCompanion上下文及router注册/测试/功能卡。保留原选区编辑、费用确认、故事归属、邮箱独立接收与停止联系规则。只主仓3000运行；本轮未占合并发布窗口；代码/类型/构建/101卡和定向验证完成，全量7795通过、1旧FFmpeg超时复跑7项通过；用户明确等主仓云层编辑完成后再合入，保留4820树。

2026-11-13 chat 01a1d3cc 故事邮箱已合本地main 1b511e32，释放合并窗口：7748全量、49最终定向、隔离MySQL、类型/构建/100卡/42迁移通过。主仓3000运行；用户允许暂停3001，其工作树和数据保留。浏览器安全策略阻止实点，邮箱状态observing，真实UI验收待续。无push/生产部署。4820工作树/分支已删除，历史outputs校验备份/tmp/story-mailbox-4820-outputs-20261113。QA docs/qa/2026-11-13-story-mailbox.md。


2026-11-13 chat 01a1d3cc 双账号故事互传验收完成并释放文档范围（未提交/合并/部署）：4820 工作树只更新 QA 与 shared-story-collaboration 功能卡，状态 partial。正式站本轮虚构测试稿从邮箱账号分享到微信账号“岱”并独立接收通过；模块新增文字已保存但旧阅读页不显示，回传通知存在但作者章节候选不可见，采用未完成。未调用付费生成、未修改其他作品；测试稿/副本/链接保留待修复。证据 docs/qa/2026-11-13-two-account-story-sharing.md，截图 /tmp/story-share-author-20261113.jpg。小程序成片观看及剪辑线共享未验收；未占合并发布窗口。

2026-11-12 chat 01a1bedb 三天代码联合发布已完成，释放跨分支收敛与部署窗口：七处来源352路径已合main并push，应用源码0e27e2aa已上线drinkingtime.top，前端b9cc5a9c。7732全量、73 MySQL、215小程序、14 Python通过；生产278资源/14脚本/13模型哈希、HTTPS与鉴权验证通过。5个闲置工作树已清理；用户3001、env、作品、素材和outputs保留，原始源码快照在release-20261112。无付费生成或数据库迁移；供应商/美术/多帧缺口仍按账本保留。QA docs/qa/2026-11-12-joint-release.md。













2026-11-11 chat 01a1bedb MJ排障续修完成并释放本轮范围（未提交/合并/部署）：同图同要求仅切MJ供应商复用已有读图与美术编译，保留新原话/报价指纹/复用来源；修改内容、图版、偏好、语言等变化不复用。302新404说明编辑地址不可用。71项、类型、98卡、diff与6项冻结哈希通过；真实3001第03镜#2046的Legnext1.62/3020.68算力报价均显示免重复读图，已取消且刷新保持，累计算力27.43、图片50/Take10/剪辑23保留。没有新增付费调用；两家仍未出图，未通过美术/视频验收。供应商问题见 docs/qa/2026-11-11-mj-provider-questions.md（未代发）。保留用户指定工作树和3001副本。


2026-11-11 chat 01a1bedb 两家MJ编辑验证本轮结束并释放范围（未提交/合并/部署）：补接302 MJ Edits原图入口、原话供应商分流/报价、持久恢复及测试。246相关项、类型、98卡、diff通过。真实3001用户确认0.834482算力后，302读图/编译通过，编辑HTTP404无任务号；Legnext沿用此前最小参数失败回执，无重复购买。新增本地读图0.07742算力，无新图；50图/10Take/剪辑23、冻结哈希保留。QA docs/qa/2026-11-11-two-mj-suppliers.md。两条原图编辑路线均未取得效果，不能宣称美术或视频验收通过。


2026-11-11 chat 01a1bedb MJ真实改图验收本轮完成并释放文件（验收未通过，未提交/合并/发布）：Legnext参数与安全错误、限定美术编译、精确镜号图片ID报价、失败卡片/字典/测试/QA/账本。3001真实302看图与英文编译、原图上传已通；两笔MJ分别V6.1/官方无flags均远端Invalid_Prompt_Parameter，consume=0，无新图或视频。读图本地账本0.14088算力，50图/10Take/剪辑23保留，冻结哈希未变。用户拒绝GPT备用方案，未提交GPT。精确图片ID直接报价/取消已页面验收，类型与70相关测试通过。QA docs/qa/2026-11-11-mj-live-acceptance.md。3001运行进程临时接入真实302视觉/上传+Legnext凭据，原.env仍为禁用测试配置；重启需区分只报价/真实模式，勿直接重复购买。


2026-11-11 chat 01a1bedb 暂停帧聊天引用与上下左右快捷键本轮完成，释放范围（未提交/合并/发布）：spine/NLE/StoryboardEditRow/ShotPreview、pausedFrameChat/Badge/contentQuote、shared/router/frameReferences/renderExportImage与测试/字典/账本。3001实测引用22秒后移播放头仍绑定原图、图标预览/刷新/报价取消、视频与时间线方向键及输入框避让；187相关/架构项、类型通过。仅新增非当前参考图2050/2051，累计算力27.21不变；一次额外修饰键剪辑测试已撤销，最终修订23，全部剪辑/音字幕内容与开测前一致、Take1617保留。冻结文件哈希未变。QA docs/qa/2026-11-11-paused-frame-chat.md；CSS动态效果明确拒绝，真实语音及付费效果未本轮验收。继续保留用户指定工作树与3001副本。



2026-11-11 chat 01a1bedb 三帧定向读取与提示词修复阶段完成，释放本轮代码/QA/账本范围：302仅针对用户已授权的48/1217/2045、2046、2047；修复严格保真renderGate丢弃偏好prompt。最新6文件143项、类型通过。继续连接仍返回Local browser use is disabled in Work settings，用户已被告知需要重新切换设置；真实302读取及三张MJ均未提交，4.86算力授权未消费。3000主仓健康、持久图片任务为空、原图/视频未改；未提交部署。QA docs/qa/2026-11-11-visual-understanding.md。连接恢复后从原页面逐图继续，勿重复询问既有授权。

2026-11-11 chat 01a1bedb 看图与视觉偏好代码阶段部分完成并释放文件：新增visualEditUnderstanding shared/service/router/hook与测试，接通精修前读图、显式分范围偏好/纠正/忘记、图版次/作者/时间与自动保存保护。123相关测试、类型、97卡、diff通过；真实3000保存用户作品偏好并刷新读回。原Qwen视觉通道含60秒重试仍timeout，UI不冒充看过且未提交媒体；改用302视觉读取的操作被自动审批拒绝，已问具体三图发送授权待答。用户已授权Legnext MJ #2045/#2046/#2047三次合计4.86算力，尚未消费此授权。原1610/剪辑修订18及音字幕保留；无提交/部署。QA docs/qa/2026-11-11-visual-understanding.md，暂存/快照/tmp/visual-understanding/。后续先完成读图通道授权/验证，再在3000对话提交三张精修，不直接生成视频。

2026-11-10 chat 01a1bedb MJ原帧精修实现与本地报价验收完成，释放本轮文件：legnextImage/storyAgent、原帧编辑资格、chatImageRevision/Gallery/StoryAgentChat、videoJobs及测试/账本/QA。186项、最终报价14项、类型/96卡/diff通过；真实3000实点#2046/#2047到Retexture 1.62算力报价。三张共4.86算力授权已询问，尚未新购媒体；当前停留#2047报价。图片效果、实际返回格式及原片运镜继承视频编辑仍未验收，不宣称完整视频流程可用。原1610/剪辑修订18/音字幕保留，未提交部署。QA docs/qa/2026-11-10-mj-original-frame-refinement.md。




2026-11-10 chat 01a1bedb 第03镜真实重渲染本地完成并释放文件：videoJobs/谱系迁移及测试、chatVideoCompletion/测试、QA和账本。修复明确首帧被拒、导入镜头谱系缺失及回执等待误报失败。27专项+58关联与类型通过；真实对话仅生成授权Take1611/V02/8秒/1.50算力，原1610/剪辑修订18保留。可播放但美术偏微缩，点彩未验收；MJ改帧确认再原视频编辑为新需求，已查接口但未接入。未提交部署，其他修改保留。QA docs/qa/2026-11-10-shot03-live-rerender.md。








2026-11-10 chat 01a1c4d0 情绪第二轮本地完成并释放文件：修复明确作品/镜头情绪被声音分流截走，共享轻量识别、前端优先路由及无关推理跳过；局部情绪历史可读镜号。195项、类型/94卡/diff通过，3000独立浏览器实测书页E1→视频E2→刷新/历史→下一音乐报价读取，零付费零媒体。临时1218已删除、10测试记忆归档。未提交部署，其他会话修改保留。QA docs/qa/2026-11-10-creation-emotion-e2e.md；章节/次级图片/手机与真实艺术效果缺口仍保留。


2026-11-10 chat 01a1c4d0 共享作品情绪首轮本地完成，释放本轮文件（未提交/部署）：公共词库单源、六函数保留，creationEmotion的范围/修订/作者/CAS保护及明确对话/API入口；文字版本、分镜主出图、配乐报价/执行接通，旧内容保留并可查询来源。11文件172项、最终重点23项复查、类型/94卡/diff通过；主仓3000 ready且真实1217只读preview前后revision=0未变，无付费/作品修改。章节UI传参、次级图片入口/手机独立对话与真实艺术效果仍待接入验收，功能卡partial。接入docs/handoff/CREATION-EMOTION.md，QA docs/qa/2026-11-10-creation-emotion.md。19个文件仅同步本轮差异，其他会话保留；新对话工作树仍附着，未做git合并。



2026-11-10 chat 01a1bedb 仓库按镜头分组本地完成并释放文件（未提交/部署）：横滑浮窗增加镜头混合媒体组、名称/版本/时长，显式选镜打开，播放不重开；对话与仓库共用旧稿显式引用，声音只返回净化身份。44专项、类型/构建/93卡/diff通过；主仓3000实测01/02/03、全片10音频、同镜回选及刷新。未知旧素材不猜归属，真实故事无视频Take。QA docs/qa/2026-11-10-shot-media-warehouse.md。用户工作树保留待后续迭代；独立上下文对话01a1c440已初始化成功。


2026-11-10 文档07联合发布已完成，释放合并/生产窗口：main代码50de687f已push，包含两个对话网页工作流及清理，保留线上1a0b8b0a算力账单。生产版本9c3613ce-f740-418b-bdbb-4c59552052be；manifest=dist.release-conversation-release-20261110.json，276产物+1worker哈希、真实域名HTTPS/登录保护/ready通过，配置与数据库未改。私有Python3.11+CPU Whisper模型补齐并完成虚构语音离线对齐；全量7116、小程序215、真实MySQL73与类型/92卡/41迁移/构建通过，原跳过保留。其他会话手机号业务修复仍未提交，outputs留本地；原生qb候选未切换/提审。QA docs/qa/2026-11-10-conversation-release.md，证据/tmp/conversation-release-20261110/；后续发布以50de687f或更新已核实基线为准。

2026-11-10 文档07全系统冗余清理本地完成并释放文件：19个产品/测试文件净删515行，旧摘要/外形弹窗、无入口偏好提醒、旧抽帧/时间轴包装及重复后端辅助实现清理；用户明确保留的六个情绪检索函数已完整恢复。225专项、补充63项及构建77草稿测试通过，类型/92卡/契约/diff通过；既有架构行数测试1项失败（StoryAgentContext4558>4528，本轮未改）。Knip条目721→695，新增0。未提交/发布/付费/改作品，其他未提交修改保留。QA docs/qa/2026-11-10-system-unused-code-cleanup.md；开工快照 /tmp/document07-cleanup-20261110/。




2026-11-10 chat 01a1bedb：对话图片可点击选中已本地完成并释放文件；关联镜头图片支持文字设置帧角色，未关联候选设帧及自由意图路由仍未打通，防止绑定接口意外替换主图。真实3000验证选中 #2038，未修改镜头或购买媒体；53项测试、类型及92卡通过。QA docs/qa/2026-11-10-chat-image-selection.md。
2026-11-10 chat 01a1bedb：两图候选停留修复完成并释放文件；候选移入可滚动对话区，识别明确拒绝，素材保留仓库。真实3000输入都不要后刷新不再显示；26项测试、最终4项、类型及92卡通过，无新付费任务。QA docs/qa/2026-11-10-two-image-chat-dismiss.md。
2026-11-10 chat 01a1bedb：完成 MJ 编辑接口只读核查并释放；Legnext 现有接入为 V7 Fast 参考重绘，官方另有 upload-paint 外部原图编辑及 inpaint 任务后续编辑；后者依赖兼容的原任务和通道。302 另有 edits 接口。对话底图自动判断和真正编辑接入尚未实现；本次未提交付费任务，右侧已有两张候选，保留原状。











2026-11-10 chat 01a1bedb 两图底图顺序核对本地完成并释放文件（未提交/发布）：twoImageChat/useTwoImageChat、相关测试与账本/QA。确认当前为302 GPT Image 2，预计每图2.86算力、两图5.72；图1优先采用当前已选完整镜头，上传图片为参考，用户明确指定底图时优先；约束构图与主体相对位置但不承诺像素锁定。302/OpenAI官方文档明确GPT Image 2默认高保真且不接受input_fidelity。36项专项、类型及92卡通过；无真实生成，待用户明确费用授权，详见docs/qa/2026-11-10-two-image-chat.md。

2026-11-10 chat 01a1bedb 视频对话两张图入口本地实现并释放文件（未提交/发布，真实付费验收待用户确认）：StoryAgentChat、chatMediaAttachments、twoImageChat/useTwoImageChat、测试/词典/账本/QA。去掉附件提取追问，识别自然改图要求，准备两张候选并经文字确认与采用；原MJ四图入口保留。3000真实故事1217用用户两张原图和原话复现到第01镜5.72算力报价，未提交付费生成；53文件462项、最终48项、类型和构建通过。生成中刷新暂只能检查仓库，结果/采用真实验收尚未完成；QA docs/qa/2026-11-10-two-image-chat.md。

2026-11-10 chat 01a1bedb 镜头图片删除修复本地完成并释放文件（未提交/发布）：storyboardReviewModel/ReviewBoard、StoryCardsBoard.intent测试、账本及QA。修复已移除父图因谱系回带再次显示；镜头保存移除 ID、显式重新关联可恢复，关联他镜图片不解除原镜归属。真实3000删除故事1217首帧#2019并刷新仍不显示，尾帧#2038及仓库原图保留，无付费生成；4文件131项、类型、92卡和diff检查通过，尾帧未实际删除。QA docs/qa/2026-11-10-storyboard-image-removal.md。

2026-11-10 chat 01a1bedb 界面刷新恢复本地完成并释放文件（未提交/发布）：EditingStudioPage、BookVideoWorkspace、storyWorkspacePreference、专项测试和账本/QA。按账户及故事记住书/视频和视频子视图；原首次入口和显式跳转保留，本机存储不可用时回退。35项专项、类型、92卡及差异检查通过；3000真实故事实测视频剪辑、书页、视频分镜稿刷新保持，无付费生成或作品改动。仅本浏览器生效，QA docs/qa/2026-11-10-story-view-restore.md。

2026-11-10 chat 01a1bedb 镜头对话修改/历史本地完成并释放本轮文件（未提交/发布）：ShotChatInspector/shotChangeHistory、StoryboardPanel/ReviewBoard/ManuscriptTable、NLE、StoryAgentChat/Context、桌面排队、字段版本/自动保存与对应词典/测试/账本。点击镜头展开原对话、按稳定身份查看历史/媒体；修复自动保存清历史、切镜排队目标漂移及表格光标被抢。新字段修订记录用户ID，旧记录如实显示未知；镜头2空白媒体区也可选中。56文件469项回归、最终历史48项、类型/构建77草稿保护、92卡验证及diff检查通过；3000实点01/02、收起展开、输入草稿清空、表格焦点、剪辑空白镜、刷新历史。真实1217仍7镜/37图/0视频Take，未新购媒体。此前声音、视频完成刷新恢复/时长策略与真实付费视觉验收等缺口仍保留，不宣称全流程完成。QA docs/qa/2026-11-10-shot-chat-history.md；截图 /tmp/shot-chat-history-20261110.png。

2026-11-09 手机号登录修复本地完成并释放代码：phoneLogin改为49字符完整哈希，修复线上70字符超过VARCHAR(64)导致验证成功后建号失败；PhoneLoginPanel长等待与发送限流提示改善。线上只读证实挑战已消费/无身份/4次列超长，未读取验证码摘要或写库。20专项通过，隔离HEAD快照类型/前后端构建、88卡和diff校验通过；未提交/部署/恢复额度/发送短信，产物/tmp/phone-debug-20261109/src/dist，QA docs/qa/2026-11-09-phone-login-repair.md。生产额度定向恢复待用户批准，未占用发布窗口。


2026-11-09 手机验收与工作流发布完成，释放提交/部署窗口：6e3ea4fe、cfa6fe12及此前4提交已push main；生产版本6b247713-cfad-4f08-831f-3cb9bdaa4536，174产物哈希、HTTPS手机/编辑页/ready通过，麦克风self已上线，配置和数据库未改。6914全量、215小程序、73隔离MySQL及最终77项通过，原跳过如实保留。真机新图片/系统分享、旧ASR上游仍留缺口；outputs私人素材留本地。详见docs/qa/2026-11-09-mobile-workflow-release.md。


2026-11-09 chat 01a1bedb 当前分镜直入视频表格、声音入口及算力报价完成并释放本轮全部文件（未提交/push/部署）：BookVideoStartButton/PublishingDraftWorkspace、bookVideo路由/Creation、directBookStoryboard、publishingVideoStoryboardPersistence/videoWorkflow、BookMusicInsert/BookSoundMenu及相关测试/字典/账本QA。用户授权真实1217最终视频V6来自分镜V2；7镜60秒、13段台词/字幕、4张原参考图和配乐14已入表，章9修订144及章10原文未变，旧视频V2/V3/V4/V5快照保留。修复旧剪辑时长/图片/字幕继承、配乐复用标记与刷新后不跳转；声音入口坐标点击遮挡修复，报价显示0.60算力。最终75项、类型、构建77草稿保护、88卡及差异检查通过；真实3000实点验收，无AI/付费调用。整书朗读13/15仍待逐镜对齐，未渲染成片。详见docs/qa/2026-11-09-book-video-workflow.md及/tmp/book-current-video-table.jpg。其余会话修改保留，发布窗口仍由手机验收发布会话管理。



2026-11-09 chat 01a1bedb 统一新版本与整书声音本地完成并释放文件（未提交/push/部署）：书页版本/生成新版本与聊天共用影片或文字流程；标题单一添加声音菜单，文字为有声书、分镜为台词，配乐和朗读按整书处理。中英法文案、转换→视频素材需求来源及长文朗读指纹/续签防重已接入。组合106项、声音18项、最终定向50项（重叠）、类型/构建77草稿保护与88卡账本通过；3000实际入口及英文截图已验收，无真实模型/付费生成。详见 docs/qa/2026-11-09-book-video-workflow.md，原其他会话未提交工作保留。





2026-11-09 麦克风/桌面听写本地完成并释放 securityHeaders、useVoiceInput、StoryAgentChat、语言词典及对应测试/账本：修复响应头禁止录音，电脑原话筒复用实时听写，短错误原位显示并隔离跨故事迟到回调。60项相关测试、类型与86卡账本通过。Chrome真实启动/出字/停止成功，测试草稿已清空且未发送；Safari已弹出录音授权，但实时识别启动超时，内置浏览器仍拒绝录音；普通旧ASR403/500未改。未提交/push/部署，不占发布窗口。详见 docs/qa/2026-11-09-microphone-permissions.md。












2026-11-06 中文三音色短试听完成并释放（chat 01a1b107，main，未提交/部署）：豆包温柔小雅/温暖阿虎、MiniMax淡雅学姐同稿66字符一次生成资产10/11/12，13.92/11.645875/12.968375秒，实际合计0.06算力。Qwen旧版本404/Model not exist，应用0扣费，未重试且未保留不可用适配。最终87专项、类型、84卡、三文件解码/206通过；只变更storyVoice302及对应测试、旁白测试、本地配置/示例/QA与账本，本轮没有保留storyNarration/storyAudioImport行为增量。默认暂为minimaxi/danya_xuejie，等待用户选择，未写书稿/分镜/Page。输出outputs/launch-video-storyboard-20261106/chinese-auditions/，QA docs/qa/2026-11-06-chinese-voice-auditions.md。

2026-11-06 ElevenLabs选声反馈复查完成并释放（chat 01a1b107，main）：用户否定Sarah英语语调中文，本作品淘汰候选9，保留历史资产/账务。只读完整25音色中仅Stella Gu标签zh但描述冷淡疏离，未找到适合温暖叙述的原生中文选项，未再付费；仅更新声音QA/功能卡听验结论，84卡校验通过，未改原对话书稿/分镜/Page。运行配置仍Sarah，下一次生成前须重新选声，不能将接口成功视为用户认可。


2026-11-06 ElevenLabs中文试听完成并释放（chat 01a1b107，main，未提交/部署）：storyVoice302/storyNarration/storyAudioImport及对应测试、本地配置/示例、账本与独立QA。302实际模型eleven_multilingual_v2、Sarah音色EXAVITQu4vr4xnSDxMaL，故事1217同稿一次生成资产9，46.718549秒，应用结算0.06算力；供应商标价约0.0699 PTC而非实际账单。84专项、类型、完整解码/206读取通过，章节9仍version108，未采用时间轴；MiniMax/OpenAI保留，未动原对话Page/实验稿与章/节/场/镜头代码。音频outputs/launch-video-storyboard-20261106/launch-video-302-elevenlabs-sarah-narration.mp3，听感待用户确认；QA docs/qa/2026-11-06-302-elevenlabs-narration.md。


2026-11-04 批量有声书/台词完成并释放 BookBlockCanvas/ChapterTextModules/BookModuleConvert、bookMedia路由/storyNarration及测试/账本：多选仅提取文字，完整原文预览/全组报价签名和源变更拒绝，结果按末源插入并入仓库；台词批量分类一次提交。91项相关测试、类型通过；3000实点六项菜单/两段朗读预览，未付费生成、未改真实书稿、未提交/部署。QA docs/qa/2026-11-04-book-multiselect-menu.md。

2026-11-04 模块删除快捷键完成并释放 BookBlockCanvas、BookWritingContext.test 及账本/QA：单选多选 Delete/Backspace 复用删除撤销，选择后书页聚焦，保护文字编辑/IME/连发/组合键。61项相关测试、类型通过；主仓3000纯内存临时页实测单删、多删、恢复与输入保护，临时文件已清理；未改真实书稿、未提交/部署。QA docs/qa/2026-11-04-book-multiselect-menu.md。

2026-11-04 引号尺寸微调完成并释放 BookDialogueText 及账本/QA：字号减半为0.625em，主仓3000截图及DOM比例验证通过，83卡和差异检查通过；未提交/部署。

2026-11-04 台词高亮引号本地完成并释放 ChapterTextModules、BookDialogueText、bookBlockLayout 及测试/账本：按分类显示绿色前后引号，装饰不入正文，布局自动留位重排。56项相关测试、类型检查通过；主仓3000既有台词截图/DOM核对通过，未改真实正文、未调用模型、未提交/部署。QA docs/qa/2026-11-04-book-dialogue-review.md。

2026-11-04 图像方案历史卡本地完成并释放 BookImageCompositionChat/History/Card/Session、bookModuleActions/ChapterTextModules、StoryAgentChat、bookImageComposition/bookMedia/shared 类型及测试账本：原任务历史显示Vn状态/时间/摘要卡，打开参数、接续最新讨论；校验源快照且重开不重复插图。54项相关测试、类型、83卡和差异检查通过；主仓3000实点既有V1/V2卡片、V2参数/结果与源变化拒绝。旧任务无时间显示历史记录，未确认草稿仍为临时，未真实生成/扣费/提交/部署。QA docs/qa/2026-11-04-book-image-history-cards.md。

2026-11-04 台词字幕分类与视频确认本地完成并释放 bookWritingStyle/chapterBlockTree/BookBlockCanvas/mergeBookText、bookVideoSource/Creation、publishingArticleVideo/publishingVideoStoryboard 生成与持久化、BookVideoChat/confirmBookVideo 及测试/账本：持久用途分类与精确台词传递，方向确认只到预览，逐镜人物/台词/背景音核对后显式采用并校验修订；旧稿/参考图/CAS/费用确认保留。139项相关回归、类型、83卡和差异检查通过；主仓3000实点菜单及V2只读核对表，第一幕2图/第三幕3图可见。未改真实正文、未调用真实模型/付费媒体、未提交/部署；完整新方案人工验收仍待试用。QA docs/qa/2026-11-04-book-dialogue-review.md。

2026-11-04 多选六点菜单本地完成并释放 BookBlockCanvas、ChapterTextModules、BookModuleConvert、bookBlockLayout、bookModuleSource、storyAudioGeneration、bookMedia/timelineMedia 及测试/账本：原位绿色把手统一文字/音乐/图像/删除四项菜单；全组选材及签名指纹、最后源之后插入、批量删除与一次撤销，拖动/缩放保留。108项相关测试、类型、82卡与差异检查通过；主仓3000实点两图多选/六点菜单/音乐弹窗通过，未调用付费生成、未删真实正文、未提交/部署。QA docs/qa/2026-11-04-book-multiselect-menu.md。

2026-11-04 书稿合并为图像本地完成并释放所登记文件：多选右键、图片菜单、自然语言三个入口统一聊天方案；轻量汇聚、原图优先302 Sunburst、逐轮确认、事务防重与GET恢复、书稿安全插入及仓库保存。216项回归、类型、82卡、差异检查通过；主仓3000实点图文混选/全文菜单/聊天触发与补充要求通过。未新增真实付费生成，未提交/部署；全链付费验收与生产MySQL仍列缺口。详见 docs/qa/2026-11-04-book-image-composition.md。

2026-11-04 分镜图片自动取回完成并释放 useShotImageRender、pollStoryboardImage、storyboardImageTask/legnextImage及测试、账本/QA：正常排队自动串行查询原任务，完成刷新画面行与仓库；切换取消、明确失败停止、十分钟后保留原恢复入口。75专项、类型/81卡/差异检查通过；真实三轮共12图已入库，新自动流程以模拟测试验证，浏览器绑定不可用。未新购媒体/提交/部署。QA docs/qa/2026-11-04-storyboard-auto-recovery.md。

2026-11-04 原图优先修复完成并释放 shared/shotImageRender、renderGate、storyAgent生成路由、useShotImageRender及测试/账本/QA：用户明确批准严格保留时取消冲突的强制重绘/无字规则；有有效参考和明确保留要求才跳过导演二次改写与历史偏好，原费用确认说明MJ不能保证像素级复刻。135专项、类型/81卡通过；未改原图/已选候选，不切模型、不付费生成，未提交/部署。QA docs/qa/2026-11-04-reference-fidelity.md。

2026-11-04 视频参考图上传修复完成并释放 imageGen/legnextImage及对应测试/账本/QA：视频按钮已走Legnext，修复本地参考图误走旧302存储代理，改用现有302文件上传，保留OSS优先和模型/报价/单次提交。219测试、类型/81卡通过，空白1像素测试图真实上传及匿名GET200通过，未发起付费生成；原参考图上传被自动审批拒绝而未执行。未提交/部署。QA docs/qa/2026-11-04-storyboard-reference-upload.md。

2026-11-04 书稿按幕多参考图完成并释放：bookVideoSource/Creation、publishingArticleVideo/publishingVideoStoryboard及持久化、storyMaterials与客户端参考图投影、测试/账本/QA。故事1217真实生成并采用V2七镜，画面行第一幕2图、第三幕3图，其余无图；V1八镜快照与原资产保留。133专项及新增画面投影39项、类型/81卡通过，未提交/部署。另用户授权旧第02镜旁白一次最高0.04算力诊断，连接失败无HTTP响应、供应商结果未知，未重试。QA docs/qa/2026-11-04-book-act-references.md 与 storyboard-voice-failure.md。

2026-11-04 旁白失败反馈本地修复完成并释放 StoryboardPanel/StoryboardReviewBoard/StoryboardMatrix：失败按故事+镜头显示在原按钮下，52专项/类型/81卡通过；1217请求178已失败且预占释放、实际扣费0。供应商真实生成仍未恢复，待用户确认一次最高0.04算力测试（尚未提交），未部署。QA docs/qa/2026-11-04-storyboard-voice-failure.md。

2026-11-04 空格播放与默认简化显示已完成并释放：StoryboardEditRow 路由、ShotPreview/StoryboardReviewBoard 焦点与默认状态、相关测试/账本/QA；176专项、类型/81卡门禁通过，主仓3000真实标题及Preview空格播放暂停、输入空格保护、默认简化和双向切换通过。未提交/部署，未购买媒体，未动用户原标签。QA docs/qa/2026-11-04-storyboard-space-default.md。

2026-11-03 文档07输入布局候选待真机：987d444已push，0.1.1103qb已上传；移除写作提示、避免普通正文键盘双重缩放、区分本机冲突与云端已保存。1673测试/类型及真实虚构标题正文保存重开和清理通过。保留Documents/Codex/2026-11-03/document07-miniapp-acceptance候选待验，释放代码/开发工具独占；未合主干/提审/部署云函数，用户冲突草稿保留。

2026-11-03 文档07小程序内部验收待用户：bf1438b隔离候选整合12ce517与main清理，1671测试及七核心云源码下载核对通过；电脑保存/重开及清理完成，0.1.1103qa已上传，待用户设体验版及新账号真机验收。微信后台站点策略阻止自动操作；未提审/未正式发布。释放开发工具独占，保留候选工作树供续验，主仓脏文件未覆盖。

2026-11-03 文档07提交发布完成，独占main收敛/生产发布窗口已释放：Web fa62493a已上线，116产物及ready校验通过；原生PR #10 CI通过并合入f53dbfe5，客户端仍待既有完整验收，未上传/提审。其他会话脏文件保留。详见docs/qa/2026-11-03-document07-cleanup-release.md。

2026-11-02 22:04 支付宝最小发布成功，释放生产发布窗口：以微信账号续修为基线，/tmp/alipay-enable-20261102/src为最新后端源码，只有返回/m与北京时间两处修复。15专项/隔离类型通过；线上manifest=/opt/Drinking-Time/dist.release-alipay-enable-20261102.json，后端SHA7572fce979a69b877e226cbbc6935f41d6ae2081f95c3ec2bf111d368ee718af，PID498425，ready/mysql/required通过。115产物除后端外全部保留；ALIPAY_PC_CHECKOUT_ENABLED=true，其余配置未改。备份dist.bak-alipay-enable-20261102。真实网页¥1/1算力下单已进入支付宝官方收银台，订单pending，等待用户扫码核验回调。后续发布必须保留支付源码修复及开关，勿用旧manifest覆盖。详见支付宝QA。

2026-11-02 支付宝准备完成（释放代码、不占发布窗口）：server/routers/computePayment.ts 返回/account 404修为/m，server/services/payments/alipay.ts 改北京时间，15项专项及77卡账本通过；未提交部署。真实应用已上线、电脑网站支付可调用、生产查单签名与响应验签通过，订单表和唯一索引就绪。线上开关仍false、零订单。微信会话仍占窗口，已询问用户能否联系协调；无授权不跨对话发消息，不重启。全仓类型检查另有computeLedger.ts:147未提交错误。证据 docs/qa/2026-11-02-alipay-readiness.md。

2026-11-02 分镜等待与移除本地完成：上述文件释放，106项专项通过；原第02镜GET恢复1996–1999，无新购买。镜头移除1997后仓库仍可预览/绑定；恢复按钮与重新打开查询原任务已接入。尚未提交/部署，发布树旧包需要同步本轮增量，禁止直接发布旧包；微信窗口仍不占用。详见storyboard-legnext QA。

2026-11-02 分镜Legnext发布准备：用户已授权部署；本会话只在隔离树打包分镜供应商/任务恢复与验证，不占用线上窗口。保留微信已部署兼容后端，待微信窗口明确释放再push/切换服务。

2026-11-02 书转电影续验完成并释放 BookVideoChat.tsx/test：历史列表后台刷新，运行等待反馈与防重复点击；慢列表回归先红后绿，25项及类型通过，实点V3进入两镜表格。未提交/部署/购买媒体，缺主图与最终成片仍待验；证据见book-video-entry QA。

2026-11-02 书转视频待发布（准备已完成、不占窗口）：用户要求合main/push/部署；隔离工作树 /tmp/book-video-release-20261102/worktree，分支 codex/book-video-release-20261102，提交 a557124e。139项视频、45项微信后端兼容、75项草稿安全测试及构建通过；线上微信扫码后端与main不同，已核对已发布源码。微信会话仍占发布窗口，待释放并核实其他发布收敛后合并/推送/部署；不得重置或删除此待发布分支。具体交接 /tmp/book-video-release-20261102/HANDOFF.md。

2026-11-02 分镜MJ过载本地修复完成并释放：storyAgent/legnextImage/storyboardImageTask/storySync/rerender及测试，分镜新请求改走Legnext V7 Fast，回执CAS与并发恢复保护。故事1214第01镜单次80点/$0.08，超时后恢复取回1992–1995四图，刷新仍显示；116项/类型/账本通过，未新增第二单、未生成视频、未提交/部署。微信发布窗口不占用，QA docs/qa/2026-11-02-storyboard-legnext.md。

2026-11-02 书内图乐复用已完成并释放 bookVideoSource/Creation/shared、BookVideoChat、timelineAudioEditing 及对应测试：正文/旧布局选图引用、书内ready音乐盘点与确认后配乐复用，保留人工轨/删除选择，持久去重、失败可续。76项相关与最终类型/77卡账本通过，实点进入视频表格通过；没有新增付费生成，未提交部署，真实带音乐成片未验。QA docs/qa/2026-11-02-book-video-media-reuse.md。


2026-11-02 微信真实出码续接（本对话）：用户授权继续至登录页出现真实二维码。占用微信扫码服务/配置及独立3001预览、相关QA/账本；Legnext已释放，现登记微信网页登录后端发布窗口，基于c155d0bc隔离准备最小扫码增量，不重启本地3000、不覆盖其他会话代码。原生独立codex/wechat-qr-live-20261102，提交3bbd25a已部署两个微信函数，云端密钥由用户保存、腾讯云二次验证已完成；Web兼容扫码后端已发布且ready/mysql/required，前端未切换。HTTPS出码网关、客户端和真实扫码继续接通，部署后云源码下载ECONNRESET待核对。

2026-11-02 Legnext发布完成并释放窗口：ed084cc3已push main并部署，书稿模块MJ V7 Fast、回执恢复及IPv4图片下载。223专项+75草稿安全、类型/构建/账本、115产物与HTTPS资源/readyz通过；生产四图同任务GET通过无新增付费。完整按钮付费闭环待验。主仓113份工作文件内容保留，临时worktree/分支已删除，视频会话不受影响。QA docs/qa/2026-11-02-legnext-release.md。

2026-11-02 视频确认直达表格已完成并释放上述文件：BookVideoChat/confirmBookVideo、VideoVersionHistory、shared/bookVideoCreation、bookVideoCreation/router、publishingVideoStoryboard及测试。收起后保留下一步，确认直达表格并保留V1/V2历史；修同段多镜丢失，真实V3特写+全景及历史展开通过。47项/类型通过；仅本地未提交/部署、未购买媒体。QA docs/qa/2026-11-02-book-video-entry.md。

2026-11-02 旧页保存恢复完成并释放 appVersion、ChapterWriting/ChapterWorkspace及测试：独立草稿恢复入口；修首次挂载抹掉冲突提示。用户当前纸船故事实点对比→保留修改→已保存→视频需求对话通过；33项回归/类型通过，无付费生成，未提交/部署。QA docs/qa/2026-11-02-stale-save-recovery.md。


2026-11-02 模块MJ版本选择本地完成并释放：用户授权直接选择，核对302目录后固定书稿文生图V7正式版，imageGen/storyAgent/BookModuleConvert及测试；206项相关测试通过，未新增付费请求/未部署，不能视为过载已解决。其他入口默认与历史任务原通道保留；详见MJ routing QA。

2026-11-02 本地MJ续验收工释放：imageGen默认普通/mj/，专用通道显式配置（取消域名推断）；首次404、修正后真实请求明确过载未受理，无候选/出图扣费，不再提交。209项回归及新增404不跨路由重买测试通过，未部署/提交，详见MJ routing QA。



2026-11-02 模块图片任务恢复本地完成并释放（未提交/部署）：BookModuleConvert/storyAgent及测试，新增回执服务/仓储/共享类型；storySync保护回执，ChapterTextModules防重复图片插入。217项回归+真实MySQL事务/多进程测试、tsc、76卡账本通过。等待中的模块不阻塞其他模块；无新付费生成，MJ旧49%仍未解决。QA：docs/qa/2026-11-02-midjourney-routing.md。保留其他助手改动。

2026-11-02 视频需求确认：已完成并释放 BookVideoChat、bookVideoCreation/shared定义及 PublishingDraftWorkspace。自由描述→条件追问真实推理通过，画册生成/重开已接通，35项回归通过；见 docs/qa/2026-11-02-book-video-entry.md。本地未提交/部署，保留其他会话改动。

2026-11-02 书转视频入口收工并释放：ChapterTextModules与EditingNleWorkspace新增共用BookVideoStartButton，BookVideoChat补步骤与处理中状态；两入口实点进入同一左侧对话，书稿/参数/历史保留。48项相关测试、类型通过，未付费生成、未提交/部署。保留其他未提交修改；未改PublishingDraftWorkspace既有差异。QA：docs/qa/2026-11-02-book-video-entry.md。

2026-11-02 草稿版本发布收工，发布窗口释放：以已上线1d79e444为基底追加ChapterWriting修复，新版本6dd8d506-7d0f-480a-9a1b-487a69db366f。仅3个前端产物更新，后端/配置不变；39专项、75草稿安全、类型/构建通过，115产物及服务器HTTPS页面资源/readyz通过。本机浏览器ERR_CONNECTION_CLOSED，线上生成闭环未验。未commit/push，其他会话文件未变，证据docs/qa/2026-11-02-writing-base-version.md。

2026-11-02 草稿基准回退修复完成并释放 ChapterWriting.tsx/test：保存确认后旧事件不得将baseVersion回退；39项测试、tsc、76卡账本通过。仅修改这两文件及QA/账本，本轮未提交/部署，其他会话文件哈希未变。续验：保留旧页草稿，新版同故事单次授权MJ请求通过prepare并到达供应商，但上游过载未受理（服务端现有3次重试），未出图、未切备用。闭环未验收，详见docs/qa/2026-11-02-writing-base-version.md。

2026-11-02 微信续验收工，释放工具/云环境占用：原生 quick-memory-conversation-20261101 干净cbac7c7，业务0523fe3。拒绝授权提示和正常设置恢复已实点；真实两轮纠正→整理→明确追加→重开通过，测试新增段落已正常删除并重开核对基线，原图/原文/历史保留。未发送测试输入和生成草稿已清空，本机虚构聊天历史保留。每日一问一次DAILY_TOPIC_INVALID后手动重试成功；DevTools Offline不能阻断云函数，已恢复Online，不计断网通过。仍缺真实新账号、真机冷启动、真实断网及其余图片/记忆入文分支，无二维码/提审。完整记录见原生docs/handoff/2026-11-01-release-acceptance-followup.md。



2026-11-01 手机图片过载隔离修复完成并释放imageGen/imageProviderHealth及测试：MJ过载只冷却自身、不污染全局失败计数，107项/类型通过；供应商未恢复，无新付费请求。备用GPT入口等待用户选择，默认MJ不变，未部署。

2026-11-01 翻译菜单精简完成并释放BookBlockCanvas：中文只显示翻译英文，英文只显示翻译中文，混合保留两个；真实双模块菜单验证、类型通过，不调用模型/不部署。

2026-11-01 电脑/手机按钮实测完成并释放文件：MobileMemoryFollowupChat/test修恢复消息误锁模块动作，MobileNewStoryCompanion修恢复聊天误标新故事，ChapterTextModules补媒体key。48项测试/类型/76卡通过，真实文章保存与旧稿对比、手机音乐播放/合并/翻译/素材新故事、跨端提醒与接收通过；图片仍供应商过载。未部署，见docs/qa/2026-11-01-web-button-acceptance.md。

2026-11-01 模块中英翻译完成并释放文件：BookBlockCanvas/BookModuleConvert、bookMedia router、新bookModuleTranslation及测试；32项专项和类型通过，虚构故事中英双向真实翻译、原文保留与下方插入保存通过。未提交/部署。

2026-11-01 聊天到文章生成衔接完成并释放：textDraftHistory/textDraftPrompt保留同故事前轮用途与禁写范围；writingCompanion指向现有生成入口；DailyLetterWelcome标明AI回信来源。6项断点回归先红后绿，82项相关与类型通过；无新付费调用、未提交/部署。生成UI与applyGenerated由来源会话负责，真实自动写入验收仍待完成；QA见conversation-exploration。

2026-11-01 文章聊天衔接前端已释放：articleGenerationOptions默认优先沿用聊天已确认的形式/篇幅/受众/用途/语气/禁写范围，最新修正优先，不将助手猜测当事实；3项回归及76卡账本通过。书稿自动保存与偏好adoption分开已更新账本。服务端snapshot/delta与伴写引导由自我探索对话负责，未部署。

2026-11-01 生成文章整理已释放文件（未提交/未部署）：StudioCreateMenu移除排版生成；TextDraftVersions/articleGenerationOptions细分形式、事实性质、篇幅与要求；appReleasePlugin修HMR误判过期；DesktopWritingContext/desktopWritingSession/ChapterWriting直接写入新稿并保留旧版。70项专项与类型通过，真实首轮出稿/保存/旧稿对比通过，第二轮模型断连可能计费未重试，直接写入新路径真实复验仍待上游恢复。

2026-11-01 手机模块聊天操作已释放文件（未提交/未部署）：MobileNewStoryCompanion跟随当前模块、MobileMemoryFollowupChat上下文栏增加生成图片/音乐和勾选合并；ChapterTextModules/bookModuleActions复用原转换与保存。42项专项及类型通过，390px实点图片/音乐窗口通过，未付费生成。

2026-11-01 桌面生成文章入口修复已释放文件（未提交/未部署）：StoryAgentChat不再因选中书模块隐藏入口；TextDraftVersions/textDraftBasis读取当前书稿含未保存修改，生成期间书稿变动不覆盖；59项专项与类型通过，实际点击模块后生成新版本入口仍可见。未重新付费调用模型。

2026-11-01 微信续聊来源修复已释放代码及开发工具：隔离树 `codex/interview-source-read-20261101` 基于架构会话67e532b，补丁86f2be9、1edeabf、8aefc77已交其整合部署。指定来源读完整记忆/原会话，拒绝缺失与错配，云上下文6000字头尾保留，并保留文档07死链删除；1649项完整检查及清理后51项相关回归通过。主仓混合代码未覆盖。开发工具由架构会话独占验新随手记；本会话虚构1101记忆正常软删除后活动数16→15。尚未交付二维码，详见原生conversation-exploration交接。

2026-11-01 手机模块默认入口与触屏菜单已完成并释放文件：MobileWorkspace默认书稿、BookBlockCanvas触屏操作常显、mobileNewStoryCompanion.css仅书稿小鸟遮挡修复。41项专项/类型通过，390px同一故事直达→模块转换菜单→有声书界面实点通过。未付费生成/未部署，QA见mobile-book-modules。

2026-11-01 手机模块可见入口修复完成并释放文件（本地未提交/未部署）：AppRouter手机editing入口、MobileStoriesPage首页直达书稿、MobileWorkspace初始入口已接通；53项专项/类型/76卡通过，390px实际点击直达手机书稿验证，保留标签与原文字稿。QA：docs/qa/2026-11-01-mobile-book-modules.md。原生模块入口与转换仍由文档04实施，不能视作原生验收通过。

2026-11-01 持续对话与表达探索首轮已释放文件：Web shared/creativeExploration、writingCompanion、storyReply 对话承接修复在main本地；151项专项、类型/76卡账本通过。原生普通模块误判/每日问题线索历史/续聊来源已接回主仓，1619项通过，独立保存点1e2a879，临时工作树已删除。真实11次短文本测试含两次失败迭代，最终纠正→试样→结束三轮通过；未部署/提审，自动长期记忆开关未改变。QA：docs/qa/2026-11-01-conversation-exploration.md。

2026-11-01 手机模块编辑 Web 本地接入完成，释放相关文件（未提交/未部署）：保留标签，复用模块保存/转换/版本，旧稿编号保存、小屏重排、多选与小鸟定位；81项测试/类型通过，390px保存重开与0.04算力朗读报价实测通过，未付费生成。原生文档04对话继续实施。详见 docs/qa/2026-11-01-mobile-book-modules.md。

2026-11-01 MJ过载排查完成并释放imageGen/BookModuleConvert文件：一次虚构提交实测302模型过载HTTP429，无任务号；精准中文映射与防重复测试101项、类型通过。未修改模型/价格/其他改图工作，未部署；上游恢复未验证，详见book-module-conversion QA。

2026-11-01 Web故事标签完成并释放文件占用：标题下MobileStoryTags与列表搜索、storyAgent标签接口/CAS保护已接入，14项测试和实际添加/刷新/搜索/清空通过。MobileStoryWorkspace仅新增MobileStoryTags import及标题下挂载，请模块编辑会话保留。未部署；小程序标签未接入。QA: docs/qa/2026-11-01-story-tags.md。

2026-11-01 素材录音权限反馈修复完成，释放useMaterialCapture/captureRecordingError：内置浏览器实点复现权限拒绝，中文恢复提示已显示；14项测试、类型与账本通过。浏览器/系统授权尚未放行，不能声称实际录音成功。未部署。

2026-10-31 图片429状态修复完成，BookModuleConvert.tsx/test文件已释放：明确限流恢复手动入口，未知任务继续防重复，6项组件测试通过；未付费重发，未部署，上游恢复待验证。

2026-10-31 合并换行修复已完成并释放：合并保留换行/空行，样式记录模块行数，光标/源转换/图片目标同步适配；72项测试、类型检查通过。未提交/未部署，QA见2026-10-31-merge-audiobook.md。

2026-10-31 本会话手机素材收集Web验收已完成本地范围，释放文件占用：标准ASR及持久任务恢复，桌面/390窄屏真实图文+MP3/M4A保存重开通过，17项回归、类型检查和账本通过。测试故事1213/1214留给用户检查。未部署，真机/系统分享待验收。详见 docs/qa/2026-10-31-web-material-capture.md。











2026-10-30 手机素材收集：`codex/mobile-material-capture` 两仓隔离开发。当前负责新增 capture 服务、仓储、手机聊天附件与系统分享入口；网页集成仅添加 schema 两表、runtime 数组、router 接线、storySync 来源保护及 visionChannel 可选禁止重放参数，保留已释放的图片/视频/每日来信改动。主仓唯一3000进行验收，不部署、不提审。

2026-10-29 live book media acceptance paused at external generation failures, files released (uncommitted): real scribble-to-subject mask and signed masked quote verified; whole/masked GPT edits return 401/-10003, MJ video routes return 404 without task ID. Routing, vision payload/annotated context/JSON, async error parsing, MJ endpoint/auth/quote fixed. 146 targeted tests plus final 93 regression tests, typecheck/ledger/migration/diff checks pass. No successful image/video candidate adoption or history-reopen test, no deployment. Preserve all originals and task receipts; see docs/qa/2026-10-29-book-media-editing.md before retrying paid work.



2026-10-29 每日一信接手已收工（未提交、本地预览）：用户批准接替旧个人记忆线同文件预留；作品选材与黄历原文展示修复完成，78 项相关测试、类型/72 卡账本通过。涉及 emotionDailyLetters / emotionDailyReference302 / almanac / dailyLetterWorks、DailyLetterWelcome / MobileDailyLetter / DailyAtmospherePanel 与测试，文件已释放。未部署，QA：docs/qa/2026-10-29-daily-letter-works-almanac.md。

2026-09-10 接管：用户已停止「9.7 DK上线微信小程序」，由任务 `01a08a06-dd10-7230-b5d4-b75fd8502d46` 承接 `codex/minigame-launch-stability` 的现有诊断改动、QA、功能账本及上线交接清单。本轮先验证并收敛发布阻塞，不占后端、不执行跨分支合并；原任务停止后的 API 状态仍滞留 waitingOnApproval。预计本轮完成验证与交接，真机及后台状态由用户补充。

小游戏安卓黑屏诊断（2026-09-10，本任务承接原小游戏同步线）：在 `codex/minigame-launch-stability` 仅改 `minigame/scripts/{build.mjs,diagnostic-entry*}`、`minigame/src/liveGame.ts` 启动标记及该分支 QA/账本。现有认证、正文与聊天业务逻辑不改，不占共享后端；不跨分支合并。原 `codex/wechat-mobile-parity` 暂不同步同路径，防止改变真机排查基线。根因未确认，诊断包不称修复版。



小游戏微信优先关联邮箱（2026-09-09）：本地已完成“微信优先独立登录，登录后自愿关联；已有邮箱保留故事和余额，微信账号有内容则停止”。仅在 `codex/wechat-mobile-parity` 修改 `minigame/src/{liveGame,liveClient,accountView,workspaceView}*`、`server/services/{accountIdentity,minigameEmailOtp,minigameAccountLock}*`、`server/_core/minigame{Router,Routes}*`、隔离 MySQL 测试与本分支账本/QA；认证 50 项、MySQL 13 项、两套类型检查及构建通过。全量仍有既有失败，详见分支 QA。未部署/上传此版，等待仅测试站更新和新版预览二维码批准；未改真实账号，不改 schema、server/db.ts 或主仓业务代码，不执行跨分支合并。保留上一轮未提交 Intl 修复。

小游戏启动兼容修复（2026-09-09）：上述专属分支已修复 `client/src/features/nayin/nayin.ts`、`shared/shichen.ts` 的无Intl路径，并补 `minigame/src/runtimeDate.test.ts`/`smoke-live.mjs`；50项定向、两套类型检查及账本通过，621.6KB修复预览已上传并交付 `/private/tmp/dk-minigame-intl-fix-20260909.png`。等待用户真机结果及本地提交选择，改动未提交；不占主仓对应源码、不部署后端。

小游戏同步线已释放合并窗口（2026-09-09）：实现 `66e36f0`，main `de22808` → 专属分支合并 `fa5a1bb`；合并后专项38项、手机版/小游戏工作区23项、两套类型检查与live构建冒烟通过。不改 main 代码、不 push、不部署；真机验收与新版界面适配仍待继续。

| 会话 | 分支 / worktree | 正在动 | 状态 | 更新时间 |
| --- | --- | --- | --- | --- |
| 06 章节投递技术验证收尾 | Drinking Time `codex/chapter-delivery-20261022` / `.worktrees/codex/chapter-delivery-20261022`；拾光家忆同名 `.worktrees/codex/chapter-delivery-20261022` | 投递额度与媒体安全测试、06 功能账本和验收交接；不触碰数据库、微信开发者工具、部署或主仓其他改动 | 两仓修复与交接均已提交：网页 `39e554ed`、`94bef0be`；小程序 `9375294`。未部署、未 push、未合 main | 2026-10-24 |
| 小游戏账号与旧故事接入 | `codex/wechat-mobile-parity` / `.worktrees/codex/wechat-mobile-parity` | `minigame/**`、新增 `server/_core/minigame*`、`server/services/wechat*`/`minigameEmailOtp*`、`shared/minigameWorkspace.ts`、`server/_core/index.ts`，本分支 `accountIdentity.ts`/`publishingPersistence.ts` 适配及功能账本 | 测试站33b5cc8上的11文件服务端增量已部署并staged；Web资源hash不变，备份 `/root/dk-workspace-staging-20260908`。**后续手机版部署须保留/集成本增量。** 微信凭据已验证并仅配置测试站，微信登录开关开启，真实wx.login/旧账号绑定待真机验收；新预览上传待明确批准。本轮整理专属分支提交并进行 main→本分支的只读合并预检；不改来源分支、不部署、不占主仓功能账本。 | 2026-09-09 |
| Codex「聊会儿」微信工作区 | `codex/liaohuier-wechat-workspace` / `.worktrees/codex/liaohuier-wechat-workspace`；`codex/liaohuier-wechat-live-auth` / `.worktrees/codex/liaohuier-wechat-live-auth` | U6 客户端认证与视觉：`miniprogram/**`；U3 小程序受限会话：`server/_core/{oauth,sdk}.ts` 及新增测试。**不改** schema、migration、`server/db.ts`、Story／账务路由 | **实施中**：前者只改小程序且不启动 dev server；后者基于最新 `main` 建干净 worktree，先 test-first 定小程序会话合同，未部署、未配置 AppSecret | 2026-09-03 |
| 视觉资产标准板 | `affectionate-bartik-1d9c06` | 原待办会触达 `server/routers/storyAgent.ts` 的 provider 白名单/估价分支 | **协调暂停、不占用文件**：旧统一账号线已随 PR #7 收工；本线若恢复，须基于最新 `main` 重新登记文件所有权 | 2026-09-03 |
| 个人记忆与每日来信执行 | `codex/personal-memory-daily-letter` / `.worktrees/codex/personal-memory-daily-letter` | U1-U7 全部已合入 `main`（`7e10858`）。**下一步 U6 会占用**：`server/services/personalMemorySelection.ts`（新增）、`server/services/{emotionProfileDailyRefresh,emotionDailyLetters,emotionDailyReference302}.ts`、`server/routers/index.ts`、`client/src/features/analysis/views/DailyLetterWelcome.tsx` | U7 完成：账号级足迹聚合、来源解析与记忆控制 API。租户边界新增失败关闭护栏（routers.ownershipBoundaries.test.ts）：personalMemory router 只要有 procedure 接受客户端身份字段或不读 ctx.user.id 就直接红，已验证真的会红。时间线 keyset 分页真实 MySQL 验证同一秒多事件靠 id 兜底不丢；来源 resolver 六种 sourceType 逐条验证归属，失败关闭；新增受保护足迹媒体端点 `/api/personal-memory/media/:eventId`，不重定向到不鉴权的 `/api/images`。顺带修一个真实 bug：日期详情曾靠「最近 100 条事件」过滤，活跃用户翻旧日期会静默返回空，已改精确查询+两条回归测试锁定。合并后主仓门禁绿：tsc 干净、452 文件/3956 用例、MySQL 集成 38/38、feature:validate 通过。来信仍未写新事件——daily_letter_version 语义留给 U6 决定 | 2026-09-04 |
| 手机端界面落地 | `claude/lucid-turing-bdeb39` / `.claude/worktrees/lucid-turing-bdeb39` | 把 `docs/prototypes/liaohuier-miniapp` 的界面落成 `/m`：`client/src/features/mobileWorkspace/**`、`client/src/app/router/AppRouter.tsx`、`client/src/features/auth/{mobileReturnPath.ts,views/AuthEntryPanel.tsx}`。**不改** server、schema、migration、tRPC 合同 | **实施中**：`83efa18` /login 按设备落点；`c919217`+`433d8f8` 外壳落地（正文常驻 + 聊聊三档 + 桌子底栏）；`4bc30a4` 修展开态点「故事」聚焦到隐藏 select。数据层未动。**回复原型线（localhost-3030-redesign）**：你提的两条我已经有了——遮罩本来就是全透明（只接点空白收起），header 拉开即收。差异说明：/m 的状态与「保存正文」在 MobileDocumentView **底部**（展开时本就被面板盖住），且没有版本/平台/修订号胶囊、没有测试模式横幅（那是小程序 mock 才有），所以这边只让出 60px 不是 152px，实测正文 385→445px。`client/src/features/mobileWorkspace/**` 确认归我，还在写 | 2026-09-06 |
| DK 上线跟进：手机 Web 与微信 | `claude/dk-launch-followups` → **已合入 main** | `client/src/features/mobileWorkspace/**`、`client/src/features/nayin/{NayinContext,views/BeverageTransition}`、`client/src/index.css`、`minigame/src/{liveGame,workspaceView,accountView,peekSpeech.test}.ts`、`client/public/liaoliao/` | **已合入 main 并推送**。手机 Web 已获用户界面确认；微信预览包已交付、**真机四项待用户回报**。遗留：存入故事弹层偶发自关（数据不受影响）；版本列表接口缺失；表情素材经用户决定不补。**注意**：`minigame/src/liveGame.ts` 在 `.worktrees/codex/minigame-launch-stability` 里另有 15 行未提交的 `bootMark` 启动打点，本轮未触及其区域，该线合并时请保留。 | 2026-09-11 |
（收工时删掉自己这行。）

渲染四张无反馈修复已收工（2026-09-08，工作区未提交）：`StoryboardReviewBoard.tsx` 改页面内费用确认和可见错误；main:3000 镜头02点击/取消实测通过，未付费生成；63项测试、类型检查、构建及功能账本验证通过。

> **2026-09-03 收敛状态：** 统一账号线和微信测试壳层已随 PR #7 合入 `main`，旧会话、
> 本地分支与 worktree 已销号，不再占用热区。后续 staging 数据迁移、小程序 live 接入或
> 视觉资产工作恢复时，都必须基于最新 `main` 重新登记；视觉资产标准板当前仍暂停且不占文件。

> **交叉点已解除**（08-24 02:41）：滚动剪辑修复线已收工，`shared/timelineCommands.ts`
> 与 `shared/timelineEditing.ts` 交还，架构收敛线 U4–U7 可以正常取用。
> **但请注意签名变了**：`trimTimelineItem` 与 `splitTimelineItem` 的 `startFrame`
> 现在是必传项，值必须是调用方按整份 items／rows 解析出来的真实起点。这是刻意做成
> 必传而不是可选的——隐式位置的镜头没有自己的 `timelineStartFrame`，漏传会静默退回
> 「整条时间线被砍短」那个 bug。U4–U7 新增的命令若要调用它们，从领域命令已有的
> 布局里取起点即可，不要在函数内部重新推导。

---

## 当前在场

## 最近落地

2026-12-26 `feat/video-edit-gen-20261225` → `main`（`48420ee7`）：打通分镜与剪辑全链路音效（`sfx`）报价/生成/对话补齐与自动上轨、视频音画自动分离（AI→`sfx`、本地导入→`source`、原画面静音防重播、`linkedVisualSourceId` 全轨去重、多段拼接保留音轨）、纯英文拟音编译与残余中文零扣费拦单（`sfxPromptCompiler.ts`）、跨轨时间窗上下文与 V2 > V1 覆盖裁决及 302 多模型视觉看帧回退（`timelineWindowContext.ts` + `visionChannel.ts`）、零前端改动的「文字版 ↔ 提示词版 ↔ 剪辑栏 + 分镜稿章节」双版本联动闭环（`shotDualVersionSync.ts` + `shotChapterBackSync.ts` + `shotStoryboardSync.ts`）；已清理重复写入路径与死代码；零新增常驻控件；未部署。交接文档见 `docs/handoff/2026-12-26-video-audio-sfx-dual-sync-handoff.md`。触达 `EditingNleWorkspace.tsx`（3013 ≤ 3014）、`CreationEditorContext.tsx`（4313 ≤ 4329）、`StoryboardEditRow.tsx`（3964 ≤ 3992）。

2026-12-18 `feat/render-continue-20261217`：按用户确认接入方案 A，新增 `video.wan-2.7-i2v` 渲染档位（`wan2.7-i2v`、`720p`、`1:1`，经 `/302/v2/video/create` 提交、`putPublicReference` OSS 托管与 `/302/v2/video/fetch/{taskId}` 轮询），接通 `creationAgent.generateShotVideo`（`renderMode: "wan-2.7"`）、`sceneVisualHookPlan`、`useSceneVisualHook` 与 `SceneVisualHookTodoCard` 模型报价显示；`tsc --noEmit`（0 错误）、6 文件 132 项单测与契约测试、热点基线及 3000 浏览器零付费界面核对全绿；触达 `shotDirector.ts`、`renderProfiles.ts`、`render/types.ts`、`render/routing.ts`、`renderProfiles.contract.test.ts`、`videoTransition302.ts`、`videoGen.ts`、`viduSingleVideo.test.ts`、`creationAgent.ts`、`sceneVisualHookPlan.ts`、`CreationEditorContext.tsx`、`useSceneVisualHook.tsx`、`SceneVisualHookTodoCard.tsx`。

2026-12-18 `feat/render-continue-20261217`：修复携带重复 `[[ref:image%3A2748]]` 的对话消息误落入失败 GPT 改图路径的问题，精简视频确认卡片（折叠尾帧列表、去除冗余清单与重复按钮）、接入渲染中每 5 秒主动轮询及完成后自动上 V2 轨，并修复 `viduSingleVideo.ts` 对 `/vidu/ent/v2/img2video` 返回纯文本 HTTP 404 时误报 JSON 解析 `unknown`（锁定扣费预占）的问题；`tsc --noEmit`、5 文件 84 项单测与热点基线全绿，并在 3000 实测精准截获该 404 根因（遵守单次提交不重试原则未重复扣费）；触达 `sceneVisualHook.ts`、`sceneVisualHook.test.ts`、`useSceneVisualHook.tsx`、`SceneVisualHookTodoCard.tsx`、`SceneVisualHookTodoCard.test.tsx`、`StoryAgentChat.tsx`、`viduSingleVideo.ts`、`viduSingleVideo.test.ts`。

2026-12-18 `feat/render-continue-20261217`：修复时间线抽帧/插图在拖拽移动后的所属镜头定位、旧时间戳标签冲突（`抽帧 45333ms` → `抽帧 · #2748`）以及旧占位槽倒挂（`第 2 张 · 落点画面 45.5s`）问题；支持选中或引用单张时间线图直接发起「从新生成镜头」直通单首帧视频方案推导与报价（写入 V2 时按图真实落位帧 `anchorTimelineFrame` 上轨），并清理了不可衔接空档的灰置按钮与冗余分支；`tsc --noEmit`、3 文件 15 项单测、热点基线与 3000 浏览器实测全绿（零付费点击）；触达 `sceneVisualHookPlan.ts`、`sceneVisualHook.ts`、`sceneVisualHook.test.ts`、`useSceneVisualHook.tsx`、`SceneVisualHookTodoCard.tsx`、`SceneVisualHookTodoCard.test.tsx`、`StoryAgentChat.tsx`。

2026-12-18 `feat/render-continue-20261217`：重设时间标尺与情境操作栏，动态生成高密主/中/细刻度（默认 10s 主刻度 + 5s/2s 刻度）与悬浮预览，支持鼠标点击标尺让红线直接落位并在该时间基础上开始播放，同时去除标尺与操作栏的内外边框及多余竖向空白；`pnpm check`、4 文件 73 项单测、热点基线与 3000 浏览器实测全绿；触达 `StoryboardTimelineRuler.tsx`、`StoryboardTimelineRuler.test.tsx`、`StoryboardReviewBoard.tsx`、`TimelineContextActionBar.tsx`。

2026-12-18 `feat/render-continue-20261217`：在剪辑模式隐藏时间尺下方重复的 `镜头` 图标列头行，由纯中文情境操作栏直接承接增删/生成/定位操作（分镜表非剪辑视图仍保留）；`pnpm check`、4 文件 111 项单测、热点基线与 3000 浏览器实测通过；触达 `StoryboardReviewBoard.tsx`。

2026-12-18 `feat/render-continue-20261217`：按方案 A 移除常驻「多选画面 / Select clips」按钮，操作栏默认 100% 展示纯中文快捷修改按钮，改由 `Cmd / Ctrl / Shift + 点击` 多项进入紧凑纯中文批量删除模式；`pnpm check`、5 文件 104 项单测、热点基线与 3000 浏览器实测全绿（无裁切）；触达 `TimelineContextActionBar.tsx`、`TimelineContextActionBar.test.tsx`、`StoryboardEditRow.tsx`。

2026-12-18 `feat/render-continue-20261217`：将时间线顶部「多选画面」条升级为全轨道情境快捷操作栏（V1 镜头、V2+ 画面片段、字幕、音频、空白处、预览版按最近点击域随点随显可点击修改按钮并收紧紧凑按钮排版）；`pnpm check`、5 文件 103 项单测与热点行数基线通过，3000 可编辑时间线实测四类轨道切换可用；触达 `TimelineContextActionBar.tsx`、`TimelineContextActionBar.test.tsx`、`StoryboardEditRow.tsx`、`StoryboardReviewBoard.tsx`。

2026-12-18 `feat/render-continue-20261217`：固定视频/视觉轨单行高度为 `2.75rem`（44px）并禁止拖拽视频时临时切换精简视口、实时重排矩阵列或触发焦点滚动；`pnpm check` 与 5 文件 70 项单测通过，3000 可编辑时间线实测 V1/V2 均固定 44px 且拖拽期间零跳动；触达 `StoryboardVisualLayerRow.tsx`、`StoryboardEditRow.tsx`、`StoryboardEditRow.test.tsx`、`StoryboardReviewBoard.tsx`。

2026-12-07 书稿视频确认采用时按现有字幕节奏分段变速。3000 使用 #1731 和 #1735 经原采用接口写入；读取确认 05 在 6.633 秒切换前后段，06 的真实 5.367 秒匹配到 9 秒。为片段保存有效素材范围，书页播放器与分镜时间轴读到同一组速度，导出使用原生 visual clips。字幕、旁白和源视频保留。16 项定向测试、pnpm check、pnpm feature:validate 通过。文件范围为 bookShotVideoLink、bookShotPictures、editionTimeline、BookConfirmedShotVideo、bookVideoPacing 与本功能卡。仍未提交或部署。

2026-12-07 书稿分段视频的超时回执在原对话内提供查单、问题反馈、仅补未发段和单独确认的备用报价。3000 已验证真实原单、分段价格、反馈预填和确认按钮的请求内容。模拟供应商验证重复确认只生成一个备用订单。代码在本地，入口为 BookSequenceRecovery 和 warehouseVideoSequence。

2026-12-07 同景视频方案卡已在 3000 实测。点击卡内图定位到本章本镜的仓库，原位换图、加图和编辑分段描述后重新报价。已核对刷新、09/10 切换、确认请求与模拟供应商的实际分段参数。本轮验收到提交边界。

2026-12-07 架构 U5 本地验收完成，释放书稿回放和发布审计相关文件。基于 `af452181` 的隔离快照通过 `pnpm verify:book` 的 276 项测试及 9 组 Chrome 回放。切回旧页后仍可读草稿，章节保存请求数不变。浏览报价的供应商提交和预占均为 0。另有 40 项发布与环境测试、37 项时间线测试通过。盘点时当前开发树与快照有 15 项文件差异，drinking-time-director 有 123 项待核对。最终合并提交待复验，本轮改动保留在本地。

2026-12-07 架构 U4 本地验收完成，释放书稿出图输入相关文件。按正文画插图并补充反馈，原图继续作为画风参考。多人分镜的预览与提交按作者勾选顺序读取用途。模拟请求核对了两节共用一张插图、整节五段文字、失败原单重绘和室内三人的站位。19 个测试文件共 447 项、类型检查、前端构建、104 张功能卡校验和 8 组隔离浏览器回放通过，浏览报价的供应商提交和预占均为 0。代码在 drinking-time-render 本地工作树，基于 `af452181`，待提交与发布。

2026-12-07 架构 U3 本地验收完成。正文插图和已删除镜头的失败单在聊天与仓库共用原单动作。浏览器从两个入口分别报价并取消，缺失参考图须明确选择，状态未知时核对原单。模拟供应商验证并发确认、迟到与重复回执、历史镜头结果只进仓库。45 个相关测试文件共 492 项、类型检查、前端构建和 7 组隔离浏览器回放通过。入口为 `scripts/verify-book-edition.mjs`。改动保留在本地，尚未提交或发布。

2026-12-05 架构 U2 本地验收完成。浏览器复现了聊天在单镜工作稿点选第 03 镜第 2 张时误写全片稿。修复后，生成准备与仓库图片采用均定位到单镜稿的青瓷碗。另一个客户端改文并撤图后，旧页面再次发送会显示冲突，保留新正文。隔离回放共 6 组，供应商提交与预占均为 0。28 个相关测试文件共 297 项、类型检查和前端构建通过。代码在本地，尚未提交或部署。回放入口为 `scripts/verify-book-edition.mjs`。

2026-12-06 分镜切剪辑已按来源镜头与选图位置接续播放头。3000 全片工作稿实测选第 07 镜到 00:56，书页和表格选第二张图到 00:59，V15 的第 04 镜到 00:30。涉及 BookVideoWorkspace、bookCutSelection、editionTimeline、EditingNleWorkspace 和书稿选中事件。只更新本地程序。

2026-12-06 本地 3000 已恢复书稿双图 12 秒视频的分段报价。第 07 镜按稿内第 3 秒切换。47 项相关测试通过，包含实际 ffmpeg 合成 12 秒和首尾帧原有的时长限制。涉及 ChapterTextModules、bookVideoFrames、bookShotProduction 和 warehouseVideoSequence。

2026-12-05 本地已修复 BookModuleConvert 中旧单锁住镜头参考图按钮的问题。3000 实测五处移除、仓库搜索与选取、取消和文件选择器。重开后原参考和旧单可见，未发起新生成。BookModuleConvert.test.tsx 的 71 项通过。

2026-12-05 书稿选中底图后可以要求保留内容、按其余图位匹配画风。在 3000 对话实测本地候选、三张参考、刷新和五处轮廓对齐。涉及 bookInlinePictures、StoryAgentChat、chatColorTransfer 与 bookInkTexture，本轮范围已释放。

2026-12-05 架构 U1 本地验收完成。第 46 批前端复现第 03 镜第二张跳到第一张，本地修复后通过跨稿定位、保存刷新、两种对照及仓库原单报价。交换有效图位会被拒绝，报价取消的供应商提交与算力预占均为 0。热点为 bookSourceField、BookStoryboardTable、bookPictureRetryBasis 和 WarehouseBookPictureRetry。回放入口为 scripts/verify-book-edition.mjs，26 个相关测试文件共 201 项通过。本轮改动保留在本地工作目录，未提交、未发布。

2026-12-05 书稿对话已在 3000 实测图标在字间拖动、从历史拖进草稿、撤销和重新识别底图。中断后按原单取回的候选在刷新后可见。已修正书稿图位和模型附件编号混用。热点为 StoryAgentChat、InlineChatComposer 和 useTwoImageChat。通用补丁见 book-inline-drag-handoff-1205，本轮文件已释放。

2026-12-05 书稿对话在 3000 实测了光标插图、多图分工、单图采用与刷新。旧改图记录也能找回原图位，待改图与三张画风参考在确认前可核对。通用改动见 book-inline-pictures-handoff-1205，本轮文件已释放。

2026-12-05 同镜道具反馈试点已释放。书稿聊天可以撤销候选图的道具沿用，生成前按当前图位和可追溯稿本选择局部，撤销后旧报价失效。画轴、茶杯、空镜、共享来源图以及书稿编辑器旧图位标识均有回归。当前本地源码通过 18 个测试文件共 383 项、类型检查和功能账本校验。改动保留在工作目录，未提交或发布，本轮未做浏览器操作或真实出图。

2026-12-05 书稿缩略图悬停放大已在 3000 实测并释放。对话回图、底图、书稿配图和出图窗参考均能在当前视窗内等比展开，点击图标仍可选图。涉及 thumbnail-preview、BookFrameChip、StoryAgentChat、ChatImageRemixTray 和 ChatImageReferenceChip。

2026-12-05 书稿对话指定道具已在本地 3000 核对。实际 GPT 改图返回一张候选。逐图检查了后续报价，并离线核对了道具局部像素和已采用画风。其余图位的成图待实际生成后复核。通用增量见 book-shot-prop-handoff-1205，范围已释放。

2026-12-05 书稿平涂调色与 MJ 构图草图已在本地 3000 核对。真实四候选只入仓，画风和色阶经原图回放复核，双手承托同一批物件的成图仍待验收。本轮范围已释放。

2026-12-05 书稿 GPT 接续已在 3000 核对。实际受理后参数被拒，原回执已核对为失败。修正远端图片 MIME 后，本地回放核实了四份输入，未再开单。

2026-12-05 书稿双手承托构图参考已冻结。3000 已对照页面和提交像素，失败图位可选原模型换通道，已受理的生成因供应商审核无新图。

2026-12-05，书稿配图区分承托动作与初次接触，依据本张判断双手归属及物体数量，补齐材质取样和候选复核。在本地 3000 核对两张接应画面和一张反应画面的参考来源及模型请求，经确认实测一单四候选，书稿与对话均可查看，原图未替换。两手承托同一物件的实图验收仍未通过。范围已释放。

2026-12-05，书稿局部改图的材质裁样与已采用画风分开传递，保留手选构图。3000 已核验同镜取色、方幅、四张原图与候选入口。供应商输出仍有色调和人物位置偏差。

2026-12-05，书稿画面可区分局部留空、观察者与松弛的物件，自动材质参考与局部复核已在 3000 验证。四张实图均保留为未采用候选，模型仍绘入上方人影；三张由本地定位标记，一张需肉眼补核。

2026-12-05，书稿图位直接展示本轮缩略图，打开的书稿对话会补取其他窗口完成的候选。3000 已验重开、切换图位、刷新及对话选图，沿用已有回执。聊天展示依赖 feedbackHistory.results 和当前书稿的候选消息。

2026-12-05，书稿接应图将原有支撑、同一物件和初次接触写入出图描述，按候选图分别核对定位证据。3000 实测四张正方形回图仍未交代完整动作。随后将自动砖面与衣装参考接入外观通道，已验证本地取样与模型参数，尚待新成图复核。

2026-12-05，书稿「分镜脉络」接入版本选择器、书稿聊天和新分镜生成。3000 核对三个故事和同一故事的三个保存版本。整稿按剪辑使用的章节统计镜头，单镜试稿独立查看，候选图留在所属图位。入口见 ChapterWorkspace、StoryAgentChat 与 shared/bookStoryboardSequence.ts。

2026-12-05，本地 3000 已验证手选图保护与创作记忆继承。21 个测试文件、295 项通过；真实图位预览核对假设与明确画幅指令、原稿修订及候选。

2026-12-05 本地 3000（未提交），书稿出图从最近已采用图读取实际画幅和像素。已实测第 07 镜第 2 张保存与重开，路由测试核对供应商画幅。涉及 bookModuleVisualBasis、BookModuleConvert 和 storyAgent 路由测试。

2026-12-05 本地 3000（未提交）：书稿图位按本拍和相邻叙述识别接应者、物件与接触点，人工明确切镜时分开。已采用的美术参数、同图位尺寸和本轮人物依据可核对，原单候选通过离线定位辅助选图。实测原图位编辑保存、刷新、旧文推断，以及一次四张候选的真实回执。涉及 bookFrameComposition、bookFrameParameters、bookModuleVisualBasis、bookPictureRelations、bookFrameCandidateReview 与书内出图窗口。

2026-12-05 本地未提交：书内生成在当前稿已采用插图中按原文匹配示例。写作采用有出处的图文，配图沿用实图配色，视频按所选首图和本段文字推进。3000 已核对配图窗口、生成提示、文字报价及单双图视频准备，生成质量尚待新候选验证。涉及 bookAdoptedExamples、bookModuleVisualBasis、bookWorkflow、writingCompanion、textDraftHistory、warehouseVideoSequence、bookMedia。

2026-12-05 本地图位取景（未提交）：书稿出图窗口按本张动作和同镜原文列出人物、物件、相互关系、画幅和焦距。3000 四个图位的窗口及生成提示均已核对，供应商参数以模拟调用验证，保留原稿和候选。涉及 bookFrameComposition、bookModuleVisualBasis、bookPictureRelations、BookModuleConvert。

2026-12-05 本地 3000，07 第 2 至 4 图位逐个实点，合计 4 单 16 张候选。第 2 张修正物件特写后能辨认贴砖垂绳，第 4 张能辨认墙下抬头，第 3 张交接关系仍待改善。刷新后从三个图位分别定位 #2608、#2612、#2615，v130 未采用新图。涉及 bookPictureRelations、bookPicturePrompt、bookModuleVisualBasis、storyAgent。未提交。

2026-12-05 本地 3000，分镜图位按此前已采用的场景、人物装束与本张动作自动选参考。实测《满城》07 第 2 张带 #2569，第 3、4 张带 #2569 和 #2515，三次点击生成均在请求出站前核对。书稿 v130，保留 12 张旧候选。涉及 bookPictureRelations、bookModuleVisualBasis、bookPicturePrompt、bookShotActions 和 BookModuleConvert。277 项定向测试通过，本地未提交。

2026-12-05 本地 3000，分镜出图会先区分同框细节和前后动作，按顺序显示已有画面与待补画面。实测《满城》07、09、10 的图位和提示词，本轮未改书稿或生成图片。涉及 bookPictureBeats、bookShotActions、BookModuleConvert、bookModuleVisualBasis 和书稿渲染。未提交。

2026-12-05 本地 3000，分镜画面描述可从弹窗或聊天为同一段增加多张配图。实测《满城》07 工作稿从 v129 保存到 v130，第 3、4 张可分别打开。原文、原图位和已有候选逐项一致。涉及 BookModuleConvert、ChapterTextModules、bookShotActions、bookPictureChatCue 和 ChapterWorkspace。本地未提交。

2026-12-04 3000 本地未提交：分镜已采用画面随版本与图位向后关联，出图多选和改画风报价展示底图、前镜与全片参考。触达 bookPictureRelations、bookModuleVisualBasis、BookModuleConvert、storyAgent、书稿图片回执与重试、twoImageChat。07 的多选和聊天报价在本地端口验收到提交参数。

2026-12-04 3000 活动树（本地未提交）：书稿候选可按本镜画风定稿报价改图，书稿 MJ 预览、请求和回执传递配方里的防摄影写实要求。触达 bookPicturePrompt、renderGate、bookModuleVisualBasis、storyAgent 路由、StoryAgentChat、twoImageChat 和 useTwoImageChat。已通过 07 第二图位的浏览器报价与提交参数验证。

2026-12-04 本地 3000，《满城》06 单图视频审核失败后可从仓库确认换模型。两张旧回执均实测显示 #2569、9 秒、万相、¥0.34。浏览器取消及拦截确认、隔离供应商回执与并发防重通过。未提交实际订单。

2026-12-04 本地 3000，《满城》07 从原图 #2567 本地调色成 #2577，已放回第 1 图位，书稿修订 129。原先原话进入 2.86 算力整图重绘；现同一句在书内编辑入口按前 3 幅调色，算力 0。刷新对话和仓库来源标签实测通过，60 项定向测试。涉及书稿聊聊、调色、仓库分镜图位；本地未提交。

2026-12-04 本地 3000，《满城》05 在原对话选中第二张，一句话按 #2559 调色并准备抬担架进门。修订 127，第 2 图位 #2571，刷新可续改。原片 #1729 前 5 秒可复用，后 6 秒 ¥0.34 待确认。涉及原聊天、调色、书稿图位和分段视频。已实测图片和报价。本地未提交。

2026-12-04 本地 3000，《满城》书稿修订 125。05 的 #2559 作为后续明暗参考，06 原图 #2560 的本地校正版 #2569 已放回原位。在编辑 06 时提交含两个镜号的原话，回执定位到 05。06 和 07 的提示词沿用确认的明暗，清除旧镜头的清晨暖光，04 保持原依据。144 项定向测试、类型及功能账本检查通过。本轮未提交或部署。

2026-12-04 本地 3000，书稿双图视频支持在原聊天持续修改。《满城》05 实际连续修改动作和结尾，刷新后报价保留 #1725 的前 5 秒，只重做后 6 秒，¥0.34 待确认。模拟单段购买及真实 FFmpeg 前后段替换已验。涉及 StoryAgentChat、bookVideoChanges、BookSelectedVideoPlan、BookCutModelConfirmation、warehouseVideoSequence、videoAssets。本地未提交。

2026-12-04 本地 3000，《满城》05 选图定位到原文，人物朝向候选 #2568。04 的 #1722 在第 4 秒开始播放。05 两段原单 #1725 共 11 秒已回到聊天，后段运动向外，方向试剪 #1728 在本镜素材仓，担架后端仍在门外。分段动作提取、历史订单显示、书稿独立视频导入与候选试剪已验证。本地未提交。

2026-12-04 本地 3000，《满城》第05镜 #2553。旧消息已恢复，直接说“背景的红色压暗一点”可取得单张报价。刷新后的已受理单图订单可自动查回，真实候选 #2559 与原图已在聊天显示。涉及 StoryAgentChat、twoImageChat、useTwoImageChat、BookImageNextStep。本地未提交。

2026-12-04 《满城》04 分段重绘验收完成。3000 按第 2 段单独报价和提交，底图 #2558，4 秒候选 #1722，原始模型片段 #1723。已核对前后排手势及肩背道具，34 项定向测试、类型检查通过，未采用到剪辑。

2026-12-04 本地 3000 接手「拾光分镜 · 视频的提示词分析」并完成失败卡重绘。已展开《满城》V4–V6 全部七条旧记录，正文插图 V2、V3、V7、V8 实点输入与报价；#2521 本地图片及已托管缩图逐字节校验。旧分镜只按原稿文字另存候选，正文单可补充要求，审核拒绝单可显式改为仅文字。修复限流中断及缩图重复处理。224 项专项、类型和 104 张功能卡通过。未提交付费订单，未发布。涉及 archivedPreviewRetry、bookImageComposition、Legnext、previewCoverCopy、仓库和书稿重绘窗口。

2026-12-04 本地 3000 故事 1258 第 51 章正文插图 V8、V7、V3、V2 已逐卡实点“反馈问题”后的“重新渲染”，切换供应商或模型取得报价。回执分别说明参考图审核、文字服务限流和上传失败，弹窗展示点选版本的段落、要求与参考图。105 项专项与类型检查通过。本轮未提交付费任务，未发布。

2026-12-04 本地正文插图失败版本卡新增「换模型重新渲染」，仓库历史卡按服务端记录显示「反馈问题」「重新渲染」。实查 3001 当前正文插图 V13 的原参考图、修改要求、GPT Image 2.5 报价。相关 62 项专项通过，未下单。涉及 BookCompositionRetry、BookImageCompositionHistory、WarehouseRenderCards、bookImageComposition。

2026-12-04 本地 3000《满城》04 接入两款 302 图生视频模型（未提交）。万相 Take 1719 已在右侧播放，5.37 秒，队员朝镜头走近，保留作候选。万相首段与即梦两段回执待核对，未合成整镜。涉及 bookMotion302、renderProfiles、videoGen、warehouseVideoSequence 与原单查询。110 项专项通过，包含同一分段重复请求与不确定订单保护。

2026-12-04 本地仓库书稿图位失败卡新增重新渲染（未提交）。保留反馈，核对原单参考并切换 Legnext MJ、302 MJ 或 GPT Image 2，显式确认单轮报价。涉及 WarehouseRenderCards、WarehouseBookPictureRetry、storyAgent、bookPictureRetryBasis 和书稿任务回执。3001 核对《满城》三张原单和切换报价；109 项专项、类型和功能账本通过。模拟提交，未付费。

2026-12-04 本地修复《满城》04 双图视频失败回执（未提交）。Vidu 原单逐段补齐审核原因，3000 原聊天卡及仓库三张卡实测可见，两笔实扣均为 0。范围为 videoTransition302、startEndShotVideoWorkflow、warehouseVideoSequence、videoAssets、仓库缩略图与书稿确认卡。

2026-12-04 本地文字版插图与分镜图像记录分开（未提交）。正文历史区显示取材段落，已入稿候选支持指定或解除段落；分镜版本保持镜号。图像方案、书稿编辑器、图像记录与段落锚点共 163 项专项通过，3001 核对文字稿历史和段落选择器。未改作品或下单。

2026-12-04 本地书稿改图记录修复（未提交）。历史候选可按图号直接选为底图，单图报价和图像方案修改写入作品聊天；分镜原单可读出 MJ 上游超时和回执消耗，另行标明文字版本错误时间。3001 历史窗口实测，188 项专项回归通过。两个 MJ 通道本轮均未交图，原单原因已核实。涉及 StoryAgentChat、BookImageComposition、bookMedia、legnextImage、bookMjLatency、bookModuleVisualBasis 和 bookModuleImageRecovery。

2026-12-04 《满城》主稿 04 候选图直达视频报价已在本地 3000 验收并释放。书稿实点「视频｜8秒」，重新打开后仍显示开场 #2512、切换 #2516、4 秒建议切点及 ¥0.96 的可确认报价。书稿版本 119，未提交渲染。涉及书稿图位、视频回执和双图动作拆分，144 项定向回归通过。

2026-12-04 本地剪辑版本切换完成（未提交）。书、分镜表和剪辑能在主稿与独立试样间切换。3000 满城章21制作单与剪辑均10镜，108秒，03在18至28秒使用#1710；章49单镜试样单列，已核对正文、排版、素材及原#1706。历史V16为110秒。涉及 workingManuscripts、VideoEditionWorkspace、ChapterWorkspace、readingTrialSelection、chapters 和 bookShotFormat。

2026-12-04 《满城》工作稿 02、03 通过现有复用入口分别接回 8 秒 #1700、12 秒 #1703。shared/shotIdentity 修复同章镜头误匹配旧镜号，01 仍读 #1687，原 13 条时间线记录和书稿、视频历史版本核对一致。3000 剪辑台实播通过。

2026-12-04 书稿插画正文取材及 MJ 画面提炼本地完成，释放书稿图像会话、渲染网关、提示词编译及对应测试。169 项专项、类型检查、实际四候选与书稿首图落位通过，候选道具仍需筛选。本地工作区未提交，未部署。

2026-12-04 本地 3000 端口恢复原「剪辑与预览」双栏。《满城》工作稿、分镜 V15/V16、视频 V2/V3 和当前剪辑均可在原剪辑台选镜播放。已实测从工作稿定位原文字段、书与视频切换版本，以及刷新后保留选择。工作稿共 10 镜、110 秒，原剪辑仍为修订 58、13 镜，书稿和视频版本数据经前后核对一致。改动涉及 VideoEditionWorkspace、editionTimeline、EditingNleWorkspace 和 StoryboardReviewBoard，已在本地验收。

2026-12-04 本地修正书稿插画提示词。BookImageComposition、renderGate、sourceFrameReading 区分素材图与逐项保真的修改要求，接续已确认配方与模块情绪。原素材离线回放已读到参考图视觉语言，MJ/GPT 发送边界及相关回归通过。未新增付费出图或部署。

2026-12-04 本地 3000 已验证视频剪辑页切换作品版本并联动来源书稿。《满城》V2、V3 均回到分镜 V1，当前剪辑修订 58 回到 V13，分镜 V15/V16 分别显示本稿 9/10 镜及无整版剪辑状态。选择与刷新前后逐项比对镜头、稿件版本、视频快照及时间线相同。涉及 VideoEditionWorkspace、BookVideoWorkspace、EditingStudioPage、readingTrialSelection、VideoWorkflowControls 和 VideoSnapshotShots。本地未提交。

2026-12-04 书稿图像失败或完成后支持切换 GPT 与 MJ，历史可直接进入下一版。BookImageComposition、ChapterTextModules、bookModuleActions 与 bookMjRender 本地 3001 实际核验：MJ 经 Legnext 使用同一参考图的核验缩图，四图已入库，首张写入书稿，结算 1.36 算力。未提交或部署。

2026-12-04 `fix/story-memory-image-render-1130` 本地完成聊聊按图文或视频选稿。文字版独立，书的分镜图文与视频分镜表共用工作稿、修订及历史版本。3000 测试故事真实双向保存、刷新，剪辑台词定位到对应原文；《满城》V16、V15 与结尾 A 试稿只读往返。涉及 workFormatIntent、EditingStudioPage、ChapterWorkspace、ChapterTextModules、BookStoryboardTable、StoryboardMatrix 和 StoryAgentChat。未提交。

2026-12-04 `fix/story-memory-image-render-1130` 本地书稿图像弹窗新增 Midjourney V7 选择。BookImageCompositionChat/Card/History、bookMedia 合成入口和 bookImageComposition 报价、提交与回执按所选模型工作。3001 实点选中 MJ，报价 1.36 算力；101 项专项回归和类型检查通过。未真实下单、提交或部署。

2026-12-04 `fix/story-memory-image-render-1130` 本地完成书稿镜头参考图多选。3000 实点《满城》第 05 镜第 1 张，仓库图 #2481、#2477 依选取顺序进入请求，人物 #2461 与画风 #2284 独立保留。批量上传以模拟导入核对部分失败处理，生成请求已拦截，未扣费。涉及 BookRoundImageReference、BookModuleConvert、storyAgent、bookModuleVisualBasis、bookMjRender 和回执。

2026-12-04 `fix/story-memory-image-render-1130` 本地修复分镜出图聊天回执和 MJ 私有场景参考。第 05 镜第 1 张在 11:21 和 11:23 的两次尝试均无供应商任务号、候选或对应出图扣费记录。BookModuleConvert、bookRenderChat、useWarehouseRenderActivity 和 bookModuleVisualBasis 已在本地 3000 验证真实参考图预检及模拟回执的准备、失败、刷新、四图回传。原回执没有额外场景图编号，未替作者补买。

2026-12-04 `fix/story-memory-image-render-1130` 作品用途推荐本地完成，未提交。storyAgent.chat、storyReply、writingCompanion、artSystemChat 与 StoryAgentChat 问答接入作品形式、平台和观众分支。184 项测试、类型检查、104 卡校验通过。3000 真实接口及隔离浏览器点选「给身边的人看 → 给长辈看」和跳过通过。自由描述调用文本模型返回 503（缺可信算力报价），生成质量尚未验证。

2026-12-04 `fix/story-memory-image-render-1130` 本地修复 chapterMediaStore 的画风图片读取目录，并补充回归测试。3000 实测《满城》第 05 镜第 1 幅画风图 #2284 返回 200，战士造型 #2461 可用。四张候选报价 2.16 算力，验证至报价，待作者确认。89 项相关测试和类型检查通过。

2026-12-04 书稿出图追问已在 3000 验证。第 04 镜 #2512 重新打开后可在聊聊中选中，回复「继续改」可接改图报价，回复「做视频」可接该图 4 秒、0.96 算力的单镜头报价。浏览器拦截核对提交并模拟一次新图回传，181 项相关回归通过。工作树本地修改。

2026-12-04 本地未提交，书稿聊天可以点击回执缩略图直接续改。3000 从 #2511 生成 #2512 后，在同一回执点选 #2512，输入框显示已选底图。涉及 StoryAgentChat、useTwoImageChat、BookFrameChip。

2026-12-04 本地未提交，书稿单张改图的人物校正由原有报价卡提交。第04镜第1张候选 #2511 已回到右侧页面。涉及 twoImageChat、useTwoImageChat、StoryAgentChat 和 storyAgent 渲染路由。

2026-12-04 《满城》第04镜单张换背景，3000实单 #2509、#2510 已读回。#2510 以 #2481 供背景、#2477 供前景，父图 #2477。右侧仓库自动定位第04镜第1张，完成后仍是候选，剪辑修订58。与两张原图并排核对，侧脸、帽子和背包保留，主城楼仍在左侧，换背景效果未通过。

2026-12-04 右侧 3000 实际重发第04镜原话，定位旧双图回执阻塞。useTwoImageChat 已改为自动查回旧单，书稿和原报价可继续使用。31 项相关测试和类型检查通过。未追加付费生成。

2026-12-04 《满城》第04镜书稿改图实测（工作树未提交）。候选可直接加入聊聊，双图换背景按唯一底图生成一张。授权实单 #2477 + #2481 生成 #2508，按原单取回，重新打开 3000 可在第04镜候选中看到，剪辑修订 58。人物、姿势保留，城墙方位未换成参考图，已补背景构图要求并实测请求；新要求未二次下单。148 项定向测试及类型检查通过。

2026-12-04 书和视频共用同一分镜稿（fix/story-memory-image-render-1130，本地）：书与视频分镜共用一份章节编辑器、选择状态及对应仓库。右侧 3000 实测《满城》V16、V15 两侧正文相同、工作稿均显示 10 个运镜字段、从书直接打开视频分镜与视频仓库 V16。保留剪辑和待核对方案。未改业务稿件。

2026-12-04 恢复《满城》右侧 3000（fix/story-memory-image-render-1130）：唯一监听切回指定工作树及原本机库。浏览器验收素材仓库、#1703 12 秒回执、「放入剪辑线」选位置和「开始第 04 镜」入口；未提交剪辑放置或新渲染。会话退出后服务继续运行，系统重启后的自动启动未启用。

2026-12-04 接续正确工作树的《满城》本地验收：#1703 可按分镜标题定位同章第 04 镜，回执按该 Take 的反馈给出衔接建议。3000 实点输入测试脚步声反馈，再打开 #2477/#2481 候选。保留仓库选位置入口，修复复用 Take 的定位所需来源字段。双图背景确认将 #2477 设为唯一改图目标，#2481 仅作背景参考。63 项相关回归和类型通过。浏览器验收拦截作品写入和渲染提交，未推送或部署。

2026-12-03 连续视频放置操作已补齐（本地未提交）：MaterialWarehousePanel 提供加到视频轨末尾，成功后可通过 timelineFeedbackLocation 定位片头。73 项回归和功能账本校验通过。3000 健康检查和浏览器连接超时，未做实页落位验收。

2026-12-03 连续视频放置指引代码已完成并释放范围：完成回执打开仓库后，顶部提示拖到下方轨道，仓库默认靠上，焦点视频置顶；加载和不可用状态明确。21 项回归通过；浏览器重试未完成。

2026-12-03 书稿双图视频时间线已发布到现有 3000 开发服务（工作树未提交）：右侧《满城》第 03 镜 #2507/#2506 生成 12 秒方案，第 6 秒遮挡硬切。卡片和模型参数逐段记录机位、人物动作和收尾。真实报价 ¥1.22 待确认。28 项定向测试通过，未发起新付费任务。

2026-12-03 书稿双图修改与仓库路由释放（工作树未提交）：右侧3000实点《满城》第03镜两张放在同一确认卡，#2497/#2500 分别使用轻度提亮和提亮加落日，合计5.72。仓库对应图位由渲染回执测试覆盖，无新增付费任务。

2026-12-03 书稿按镜号绑定改图及入库下一镜入口释放（工作树未提交）：右侧3000原样发送后识别第03镜两张已插入图 #2497/#2500，第二张接落日要求并打开改图确认。Take 1700 提示并实点进入第03镜。

2026-12-03 连续视频完成回执放入剪辑线入口释放（工作树未提交）：右侧3000实点《满城》Take 1700，从聊聊进入剪辑与预览，仓库对应视频位于第一项并可选位置。未写入剪辑线。

2026-12-03 聊聊旧待发项清理释放（工作树未提交）：desktopChatQueue、useDesktopChatQueue、StoryAgentChat、多语言和回归。已核对的书稿衔接补充从待发列表移除，暂停原因可见。右侧3000刷新实测旧气泡不再出现，已合并历史保留。

2026-12-03 书稿视频反馈到修订报价已释放（工作树未提交）：原成片#1697已逐帧核对，发现场内动作受同图首尾锁定。修改版沿用Vidu既有单图动作配置及本地推近/叠化和硬切。右侧3000已有¥0.95确认卡；未重复发单。

2026-12-03 书稿自然语言到尾帧渲染计划已释放（工作树未提交）：聊聊、书稿的现有视频计划入口、确认卡滚动和测试。右侧3000发送两条原话合并为一轮后自动显示第02镜衔接计划，恢复现有#1697，没有新单。

2026-12-03 书稿尾帧确认链释放（工作树未提交）：ChapterTextModules、BookShotJoinPreview、BookCutReceipt、BookCutModelConfirmation 与 warehouseVideoSequence。右侧现有 3000 实点第02镜，尾帧 #1687、两张书稿图和 8 秒 ¥2.05 新方案已显示，留待确认。

2026-12-03 `fix/story-memory-image-render-1130`（本地未提交）书稿视频首尾帧补充可与排队中的同一方案合并，已中断的请求提供「与上一条合并」，合并后保留手动发送。已提交的模型任务不会改写或重购。15 项聊天队列回归通过。

2026-12-03 `fix/story-memory-image-render-1130`（本地未提交）书稿硬切方案接入模型分段报价和聊聊确认。3000 实点《满城》02 确认 ¥2.05，原方案候选 #1694 回传，未采用。确认卡实测缩图可悬停放大、点图进入书稿原图编辑、移除一张暂停确认，图标为正文同款 32px。已确认模型任务卡随对应回执保留；分段合成以报价时长为准，旧候选不重算、不重复下单。

2026-12-03 `fix/story-memory-image-render-1130`（本地未提交）《满城》第 02 镜重新实点选择首图后，聊聊先显示核对中的状态，再回显 #1693 并标明 0 算力本地剪接。播放器显示 #2491 开场、第 3 秒硬切 #2439、第 8 秒落在 #2439。25 项相关回归通过。右侧内置浏览器连接超时，使用另一个已登录浏览器验同一 3000。02 缺模型视频镜头绑定、计费账户可用算力为负，未提交模型渲染。

2026-12-03 `fix/story-memory-image-render-1130`（本地未提交）书稿切换预览直接回显在聊聊消息。3000 实点《满城》第 02 镜旧回复内的 #1693，书内图片编辑面板关闭时仍可播放 8 秒；再次选择起始图后，新回复显示同一条成片。25 项回归通过，无新生成、采用或剪辑线变更。

2026-12-03 `fix/story-memory-image-render-1130`（本地未提交）书分镜选定起始画面后直接渲染已核定的 0 算力双图切换，已有同报价成片时复用。3000 第 02 镜自动生成并播放本地候选 #1693，8 秒，#2491 在第 3 秒切到 #2439。再次选择复用同单，空候选分支拦截验证只发一次 0 算力请求。26 项回归通过，候选未写回书稿或剪辑线。

2026-12-03 `fix/story-memory-image-render-1130`（本地未提交）第 02 镜视频入口将选择带到聊聊最新消息。3000 实点《满城》两项：播放第 01 镜已确认视频 #1687 的实际末帧到第 02 镜 #2491 的叠化，及直接从 #2491 打开第 02 镜 8 秒本地预览确认，第 3 秒切到 #2439、0 算力。24fps 合成样本回验尾帧抽取。未确认生成或写剪辑线。

2026-12-03 `fix/story-memory-image-render-1130`（本地未提交）人物造型保存成功的回执直接更新书页头像，弹窗关闭后仍生效。3000 用《满城》彭正谟模拟迟到回执并挂起素材刷新，三个头像从 #2456 切到真实已采用的 #2457；拦截写入。19 项相关回归通过。

2026-12-03 `fix/story-memory-image-render-1130`（本地未提交）分镜出图只保留一个镜头参考区，已选缩图右上角可移除本轮引用。3000 实点《满城》第 03 镜第 1 张，移除画风 #2284、黄甫俊 #2462、仓库图 #2499 后缩图即时消失；仓库可再次选到 #2499，报价随人物参考更新。86 项相关测试、类型和 104 张功能卡验证通过；未生成或修改书稿。

2026-12-03 `fix/story-memory-image-render-1130`（本地未提交）书页整图修改遇到中断保留原话。已知回执可查原任务；无明确回执可核对同图历史或回到原要求报价，需另行确认。状态比较防止旧响应覆盖新尝试。组件及编辑器回归、账本通过；3000 健康检查超时，未完成 #2494 浏览器点击验收，未发新渲染。

2026-12-03 `fix/story-memory-image-render-1130`（本地未提交）改图历史缩略图实点可放回当前书稿图位，保留尺寸与裁切、不同图位不联换。3000 从 #2465 点 #2497，模拟保存确认正文只变更一处 URL，图位 ID 保留，随后读回真实章节仍为原版本。88 项定向回归通过；无真实换图或新订单。

2026-12-03 `fix/story-memory-image-render-1130`（本地未提交）点书页图片显示图号和对应的改图要求、结果缩图及版本编号。3000 实点打开源图并读到两次已有修改，另以 API 核对其他图不串历史。19 项书页媒体回归、类型及 104 卡通过。涉及 BookMediaChat、bookMedia 路由、bookImageFeedback、字典和测试，未下单或采用。

2026-12-03 导演与书分镜相机主体提示词本地完成。区分反应特写、人物环境关系与人物视点，视频编译保留明确的景别和机位。已同步 3000，192 项专项通过，复跑仍有 3 项失败，改动前版本也可复现。实际出图和视频效果待验收。

2026-12-03 `fix/story-memory-image-render-1130`（本地未提交）书稿聊聊修复结果图继续改光线与纯亮度命令串线，3000 实点 #2496 底图及 2.86 算力报价，账户可用余额负值，未送单。涉及 StoryAgentChat、inlineChatDraft、luminanceGradeIntent 和测试/账本。

2026-12-02 `fix/story-memory-image-render-1130`：聊聊菜单恢复图文排版、接入书稿分享权限。协作交付 79a8ad5d 和 director 三笔经隔离验证后同步 111 个文件到当前 3000 工作树，保留本地未提交分镜功能。3000 实点分享设置、排版及邮箱发送面板；77 项集成和 129 项制作回归、类型、账本和 diff 检查。未发送、生成、提交或部署。远端 29eef95f 的 147 个变更文件里 84 个与现场一致，其他仍需逐项核对；分支基线未移动。

2026-12-02 `fix/story-memory-image-render-1130`（本地未提交）env:status 显示 3000 工作树基线，--latest 直查远端 main 并在落后或无法确认时失败。现场 af452181 落后 29eef95f 三个提交，只读预检含 56 个文本冲突文件，原工作树未合并。3000 实点「书 → 发送 → 分享文章链接」核对权限选项，未创建链接。

2026-12-02 `fix/story-memory-image-render-1130`（本地未提交）分镜制作窗可分开选仓库/电脑画面参考与人物造型版本。3000《满城》实点 #2454 与 #2429 并拦截至生成，#2445 保留；本地上传实点走模拟导入。工作稿第02镜第1张已明确城下通讯员视角和伪军摆手，实读提示词只把伪军 #2431 当出场人物。第07镜第1张同一角色的画面名称同步改为伪军。聊聊实见描述保存后的继续提示，采用图片后提供下一镜检查建议。110 项相关回归和 22 项恢复回归、类型、104 张功能卡和差异检查通过，零新订单。

2026-12-02 `fix/story-memory-image-render-1130`（本地未提交）3000《满城》在聊聊实际发送「把守军和伪军改成同一个人」，保留伪军为主称呼、守军为别名，第02镜第一张读回伪军。临时故事实点添加、改名、从图位移除及撤销、合并和从故事移除，验收故事已移入回收站。人物事务、旧标签页同步、画面出场与记忆复用同一档案，原造型保留。96 项专项和类型通过，未调用生成。

2026-12-02 `fix/story-memory-image-render-1130`（本地未提交）书分镜运镜行播放剪辑已确认视频，采用及剪辑区间共用。3000《满城》V16 第 01 镜「马停了」导入并采用 #1687，剪辑末尾 1:48–1:58，实点打开播放器和修剪手柄，保留原十一镜。87 项专项与类型通过。涉及 bookVideo、bookShotVideoLink、bookShotPictures、书分镜视频按钮和剪辑侧查询刷新。

2026-12-02 `fix/story-memory-image-render-1130`（本地未提交）图片缩略图停留后显示大图。3000 实测《满城》V16 正文、运镜行和工作稿 #2465 直达对应图片的书内改图，折叠对话自动展开并聚焦；制作窗当前图、候选及参考图、仓库和人物缩图均实测。116 项定向回归、类型与账本通过，未发送或下单。

2026-12-02 `fix/story-memory-image-render-1130`（本地未提交）书页视频支持两张已放入本镜的原图生成零算力硬切预览。3000 实点《满城》第 01 镜生成 #1683，浏览器播放和重新打开均通过；10 秒 1080 方画幅，第 4 秒硬切。第 02 镜实测正确读取 #2445、#2454 和 3 秒切点。101 项相关测试和类型通过，预览未采用到正文，不包含人物动作或声音。

2026-12-02 `fix/story-memory-image-render-1130`（本地未提交）书页视频用本镜图位及静帧识别切远景、切到门外等表达，在报价与提交都拒绝漏传图片的方案。主仓 3000 实点《满城》第 01、02 镜确认已停止错误报价；95 项相关回归、类型通过，未渲染、扣费或写剪辑线。涉及 bookMedia、路由回归与账本，双图成片仍待接入。

2026-12-02 `fix/story-memory-image-render-1130`（本地未提交）分镜出图按本张地点和站坐关系编译，保留全片美术与画幅；跨轮候选按图位重选，确认后收起并由对应仓库图位跟原回执。已在 3000 的《满城》第 03 镜核对两轮八张原图及提交、入库时间，V16 和工作稿实点核对入口。实测本轮未购买图片。

2026-12-02 `fix/story-memory-image-render-1130`（本地未提交）修复明确要求切分镜图时仍可购买单图视频的报价。涉及 bookMedia、BookMediaChat、路由回归及账本。3000 实点《满城》V16 第 01 镜起始图 #2434，10 秒原运镜保留，页面提示当前只支持一张图，未下单。多图切换成片尚未接入此入口。

2026-12-02 `fix/story-memory-image-render-1130`（本地未提交）分镜聊天和输入框里的图片菜单都可打开指定图位的画面编辑器。3000 在《满城》V16 实测菜单选第 03 镜、刷新后回复第二张，以及直接给第一张传入临时描述、查看提示词并取消。涉及 useBookPictureChat、bookPictureChatCue、ChapterWorkspace 和 ChapterTextModules。未付费生成。

2026-12-02 `fix/story-memory-image-render-1130`（本地未提交）分镜画面制作窗收成单一描述、提示词链接、参考缩图和费用按钮。3000 用《满城》V16 第 03 镜实际试改再取消，确认预览同步、新旧描述均沿用 1:1。BookModuleConvert、BookPicturePromptLink、bookPicturePrompt、bookModuleVisualBasis、storyAgent 及回归测试。

2026-12-02 `fix/story-memory-image-render-1130`（本地未提交）分镜按图位显示采用照片并沿用到视频报价。3000 实点《满城》V16 第 02 镜，第二张图片制作窗回显 #2454，聊天选择第二张及刷新后再选均打开同一张 #2454 的 8 秒、1:1 报价。未提交图片或视频生成。涉及 BookManuscriptPicker、ChapterTextModules、ShotPictureHistory、BookMediaChat 和 bookProductionChat。

2026-12-02 `fix/story-memory-image-render-1130`（本地未提交）分镜仓库按稿件版本切换镜头与参考，人物资产显示最新造型并可点图翻阅历史。3000 实点《满城》V16、V13、分镜工作稿、文字版、视频，战士四版和通讯员采用状态。48 项专项通过。涉及 EditingStudioPage、MaterialWarehousePanel、bookWarehouse、BookWarehouseReferences 和 VisualAssetLibrary。零业务写入与算力。

2026-12-02 `fix/story-memory-image-render-1130` 分镜版回显当前画面和人物原照。3000 已从《满城》V16 第 03 镜打开图片制作窗，黄甫俊 #2455 默认勾选，画风 #2284，画幅 1:1。验证到报价为止。本地未提交。

2026-12-02 `fix/story-memory-image-render-1130`（本地未提交）Chrome 在 3000 的《满城》V16 实点仓库 #2454 加进对话，发送“这个放入02镜的第二张图”。书稿修订 107，刷新后第一张 #2445、第二张 #2454，聊天回执已保存。44 项定向回归通过，本轮 0 算力。

2026-12-02 `fix/story-memory-image-render-1130`（本地未提交）《满城》V16 逐图人物可点击 × 或用删除键移除。Chrome 的 3000 页面已实测第 04 镜第一张移除队员、另开同页确认第二张仍有队员、原页撤销并读回恢复。第 03 镜实点核对黄甫俊与郭云彪的台词及动作依据，门边干部归入背景。渲染读取该图的名单，模拟请求验证移除不会引入旧人像或强制空镜。135 项定向测试，本轮无真实生成。

2026-12-02 `fix/story-memory-image-render-1130`（本地未提交）3000《满城》V16 的逐图人物入口已恢复，已保存资料可单独报价。黄甫俊和彭正谟的原照裁片 #2455、#2456 已绑定本故事人物档案与 MEMORY.md。实际前端三次确认，按原单取回两张主角定妆 #2462、#2457 和四张战士装束候选 #2458–2461，全部 1024×1024。未代选定稿。报价 7.08 算力，账户本地流水汇总前后相同。涉及 ChapterWorkspace、BookManuscriptPicker、savedShotCue、BookCharacterReview、BookCharacterPortrait、bookCharacters、textSceneIntent、storyMemoryDocument、人物定妆及书稿人物确认路由与服务。110 项定向测试通过。

2026-12-01 `fix/story-memory-image-render-1130`（本地未提交）分镜工作稿的聊天确认可携带刚讨论的方案进入试改和报价流程。StoryAgentChat、storyboardTrial、FilmVersionDraft 和阅读版本选择已接通。106 项定向回归及类型检查通过，另用工作稿和已存版本的两个阅读组件核对 3000 的真实正文。《满城》分镜 V16 已补录，工作稿第 106 版共 10 镜。右侧标签页不可直接读取，本次无额外算力。

2026-12-01 `fix/story-memory-image-render-1130`（本地未提交）书稿聊天按镜号打开工作稿的画面制作，按每张原文选择，输错序号可重选。StoryAgentChat、useBookPictureChat、ChapterWorkspace、ChapterTextModules、BookShotDocument、bookProductionChat 接回原渲染窗口和制作对话。180 项定向测试、类型检查和功能账本通过，3000 已返回更新后的前端模块。右侧标签访问未开放，尚未在用户页面发送消息或核对当次报价。本轮未新增订单。

2026-12-01 `fix/story-memory-image-render-1130`（本地未提交）书稿画面和仓库缩图可一起加入对话，确认合计报价后生成两张独立候选，按各自原回执取回。3000 核对《满城》#2439、#2450 均为 1024×1024，未确认请求只返回报价。隔离组件实点选图、换底图、发送、报价和确认；模拟传输逐字节核对两份请求的两张原图，216 项定向回归、类型检查和功能账本通过。当前聊天无法控制用户右侧标签页，本轮未真实下单。涉及 BookFrameChip、MaterialWarehousePanel、StoryAgentChat、twoImageChat、storyAgent 图片路由与图片任务记录。

2026-12-01 `fix/story-memory-image-render-1130` 本地 3000 未提交。BookCharacterReview、BookCharacterPortrait、BookOutfitField 支持拖入外部装束图片、同窗编辑、保存所选人物并给单个角色报价。识别可跳过，最后确认才提交渲染。13 个文件 130 项定向测试、类型和 104 张功能卡通过。隔离 React 弹窗已验证拖入、手写、识别未返回及失败、重试报价、修改后重新保存与原单查询。3000 前端模块可读，当前会话无法代点实际浏览器。本轮未向供应商下单。

2026-12-01 `fix/story-memory-image-render-1130` 本地 3000 未提交。书稿人物外观复用仓库分组与行内图标签，新增装束识别、作者编辑与新人物定妆参考。3000 已实读《满城》截图对应的 #2431，识别出帽形、衣领与斜挎带。本轮未购买造型或写入故事。12 个文件 120 项测试、类型和 104 张功能卡通过。GPT 图片输入、原单恢复、入库及防重已模拟验证，右侧浏览器无法代点。

2026-12-01 `fix/story-memory-image-render-1130` 本地 3000 未提交。BookCharacterReview、ChapterWorkspace、BookModuleConvert、bookModuleVisualBasis 和 storyAgent 已按本画面出场名单展示和传递已采用造型。经作者授权，《满城》第 01 镜两张 GPT Image 2 候选分别以通讯员 #2429 和通讯员 #2429／伪军 #2431 为人物参考，均带 #2287、#2284 画风参考。原单回传 #2434、#2435，均为 1024×1024，本轮合计报价 5.72 算力。231 项定向测试、类型和 104 张功能卡校验通过。已核验 3000 资源和实际候选，右侧界面未实点。

2026-12-01 `fix/story-memory-image-render-1130` 本地未提交。书稿人物标签接入 Legnext 单人造型、原单恢复、视觉资产仓库与按出场人物选参考。3000《满城》通讯员和伪军各一单、各四个独立人物草稿，八张 1024×1024 原图核验。248 项定向测试、类型检查与 104 张功能卡校验通过。右侧浏览器控制不可用，已验证服务和组件，造型等待作者选择。

2026-12-01 `fix/story-memory-image-render-1130` 本地未提交。书稿生成可固定 Legnext，按本轮选择分别发送人物和画风。3000 第 02 镜的 #2284、#2287 已从当前原图重新核验，可复用昨天的缩图。262 项模拟测试及类型检查通过，实际供应商下单、人物审核及右侧浏览器实点未验。

2026-12-01 `fix/story-memory-image-render-1130` 本地未提交。BookModuleConvert 恢复画风缩图预选与手动取消；bookProductionChat、书稿编辑器和 bookWorkflow 将操作成功后的建议接回原故事对话。214 项定向测试、类型检查及隔离界面验证通过，3000 只读核对《满城》当前分镜建议。未在用户故事里写入或下单。

2026-12-01 `fix/story-memory-image-render-1130` 本地未提交。BookFrameChip 默认显示本图完整描述，图片缩略图与人物入口继续并列。3000 已提供新组件，隔离交互验证点开前能读描述、点开修改后返回正文立即显示新文字。70 项相关测试与类型检查通过。

2026-12-01 `fix/story-memory-image-render-1130` 本地未提交。ChapterWorkspace、BookFrameChip、BookCharacterReview、bookWorkflow、storyCreativeMemory、bookModuleVisualBasis 和 renderGate 接通采用文字后核对人物、每图出场标签及出图身份。隔离交互验证稍后、回到核对、改称呼、逐图指定、空镜和重开。3000 只读核对《满城》分镜 V15 第一镜两张图的人物候选，未写入真实故事或下单。

2026-12-01 `fix/story-memory-image-render-1130` 本地未提交。BookModuleConvert、ChapterTextModules、bookShotActions、savedPictureSource 接通制作窗口画面原文回写，BookFrameChip 和 BookBlockCanvas 移除单独的编辑铅笔。隔离窗口实测保存、关闭、标签更新与重开，模拟出图读取新描述。164 项测试与类型检查通过，3000 已返回新版模块。未在用户故事内写入或向供应商下单。

2026-12-01 `fix/story-memory-image-render-1130` 本地未提交。BookMotionTextEditor、BookFrameText、BookFrameChip、ChapterTextModules、BookBlockCanvas、useBookTextRange 已接通原位编辑。3000 已提供新版模块，142 项定向测试与类型检查通过。隔离组件验证中文输入、标签两侧编辑、悬停全文、按图打开、跨段复制及长度限制。右侧浏览器本轮无法代点，未改故事正文或提交渲染。

2026-12-01 `fix/story-memory-image-render-1130` 本地未提交。工作稿、制作单及已保存版本可在运镜文字的切点查看逐图描述与缩略图，按原模块进入出图；待采用试稿可先修改、显式采用后准备制作。BookBlockCanvas、BookFrameText、BookShotDocument、FilmVersionDraft、bookShotPictures。3000《满城》九镜十五张只读投影已核对，183 项测试、类型与 104 卡验证通过。右栏实点受本次浏览器连接限制，未提交真实渲染。

2026-12-01 `fix/story-memory-image-render-1130` 本地未提交。MEMORY.md 已接通来源摘录和文档提取，分镜生成复用已存资料。《满城》第267至270页已在3000读回，九镜文字试稿已保存待审。涉及 storyMemoryDocument、storyPictureRecall、bookPageReading、bookWorkflow。

2026-12-01 `fix/story-memory-image-render-1130` 整片导演分镜与聊天记录在 3000 接通。真实原话发送定位到整片文字报价，聊天目录按时段回到同一生成卡。史料摘录独立为出处，逐图沿用现有编号画面，本图站位优先。238 项和类型检查通过，真实文本停在报价，未提交媒体或部署。

2026-12-01 `fix/story-memory-image-render-1130` 在 3000 找回小图版本标签、原图预览、加图候选、字间位置与出场秒数。书页和剪辑的主图同步由隔离路由回归验证，工作稿聊天恢复已有图的逐镜整理。视频试图和书页正图复用多人站位及动作归属。已释放本轮文件范围，供应商提交走模拟。

2026-12-01 `fix/story-memory-image-render-1130` 书稿聊天的完整拆图指令直接写入并保存同镜多条画面描述。3000 实测满城第 03 镜刷新后保留两条描述和原插图。125 项回归及类型检查通过，本轮未下单。

2026-11-30 `fix/story-memory-image-render-1130` 本地 3000 核对创作缺口建议和书页同镜多张画面。分析建议、书页按钮和聊天共用书稿字段，每张画面独立保留来源和候选。保存与下单走模拟回归，保留《满城》原稿与聊天草稿。

2026-11-23 · 网站创作漏斗离线候选以正式第五批 7679710b 为基线，保留主预览引用当前帧及此前上线修复，追加漏斗 0044。采集默认关闭；新版审阅视频与聊天大图埋点仍暂缓。

2026-11-19 `fix/shared-compute-account-20261119` 本地待审查。生产缺库时注册和绑定拒绝，验证码摘要与挑战绑定。隔离 MySQL 覆盖并发注册、回滚重试及钱包绑定竞争。网站全量与同期基线失败集合相同。

2026-11-16 a3193d7c cursor/shared-compute-account-bind-ff25：平台注册授权和验证码摘要写入 MySQL，与建号、身份、额度和首次赠送同一事务。隔离本机 MariaDB 已测跨进程单次消费、过期、回滚重试和冲突。未在生产执行迁移，未合并、未部署。

2026-11-16 f15b4154 cursor/shared-compute-account-bind-ff25：缺少可信邮箱验证的平台新用户先验证邮箱或手机，再在同一事务里建号并赠送 5。未验证回调和会话同步不建号；命中已有邮箱或手机号只冲突，不合并。未合并、未推 main、未部署。注册挑战的 MySQL 持久化与并发未执行。

2026-11-16 BUG小克星 cursor/shared-compute-account-bind-ff25：注册额度与赠送同一事务；已验证邮箱不拆新号、不合并余额。未合并、未推 main、未部署。MySQL 集成仍未在本环境执行。小程序 reserve/settle 与正式包 0.1.1113m 仍未验收。

2026-11-14 chat 01a1d3cc 释放邮箱代码/部署/开发工具窗口：受控后端158f1c04及真实网页双账号局部双向收发、本人小程序接收/复开/分享撤销已通过；原稿恢复、网页新增副本软删除，私密虚构来稿按授权保留。官方样式及上传副本空白压缩未消除包限；用户另批准8张PNG无损IDAT压缩，原像素/标记与开发原图不变，d034707类型+1906项及首页通过，0.1.1113m实际上传成功（主包2096871字节）。用户已确认后台体验版为0.1.1113m，好友真机/媒体/完整剪辑线仍未验收；未改云配置/业务，QA mailbox-live-acceptance。

2026-11-13 chat 01a1d3cc 释放邮箱代码/云部署/开发工具范围：原生015ed242双函数已授权部署且23份业务源码一致，客户端d3a351a/9b91007修复实点发现的WXML编译及云错误外露；集成7b72bd0保留8221ba3，1904项基线+13专项/类型/wcc/真实失败重试通过。邮箱客户端未上传、三开关仍关闭；0.1.1113a不含邮箱页，正式独立登录码过期待本人确认，真实收发/播放/撤销未验收。文字版本修复1e6059f6已上线，110项/281产物/ready/鉴权通过；媒体未验收。QA为mailbox-live-acceptance与book-version-generation-repair，未碰其他会话文件或真实故事。

2026-11-13 chat 01a1bedb 正式连接与小程序入口修复完成，释放部署范围：e74800c7已合main/push并上线，前端900de010。Mac错误代理路由已加本站域名及服务器/32直连；TUN/显式代理均恢复。用户新二维码原样上线（11月19日前有效），18入口/77草稿保护/类型/99卡/构建、279文件/14脚本哈希、HTTPS/鉴权及同机双路径验证通过。3001/PID17192与全部内容保留，无迁移或付费生成。浏览器自动操作因URL限制停止，未绕过；真机扫码未验收。QA docs/qa/2026-11-12-connection-and-miniapp-entry.md。

2026-11-12 chat 01a1cdf8 选中图树冠改色本轮完成并释放文件（未提交/合并/部署）：shared/service/local worker/hook/view与回归修复2062被换成2088的来源问题，风格化树细轮廓、取色对象与编辑范围分离；3001原聊天2062→R8→R9/2092，960×960，275864像素变化、范围外/保护区0，旧图/云/飞机/剪辑24/声音/Take保留，无付费。60TS/14Python/类型通过；美术效果待用户认可，仍可能漏小树，整镜视频未接通。QA docs/qa/2026-11-12-selected-image-tree-color.md。

2026-11-12 chat 01a1cdf8 云层定位本轮已完成原页面验收（未提交/部署）：本地局部语义+SAM2、改单目标保留其他候选，15项TS/11项Python及类型通过；3001/Story1217 R7云范围224369像素，森林2091及飞机逐字段保留，所有媒体/剪辑24不变，无付费。QA docs/qa/2026-11-12-cloud-region-refinement.md。继续处理用户新反馈：截图2062整体配色已认可，只树木改绿。

2026-11-12 chat 01a1cdf8 原页面多帧范围确认本轮释放范围（未提交/合并/部署）：现有3001原对话抽当前Take1617五帧2086–2090，范围修订与“确认森林范围”返回候选2091（960×960、57494像素变化，范围外/保护区0变化）。71项TS、6项Python、类型与99卡账本通过；共享视觉编码10.74s→1.45s、同帧缓存5.45s。Story1217剪辑24、Take/选用/声音不变，无新付费。新卡chat-keyframe-region-review为partial，部分树冠漏选/边缘效果、飞机云形态/整镜视频、通用刷新误回另一故事仍未通过；不能宣称上线。QA docs/qa/2026-11-12-product-frame-region-review.md。其他会话修改和用户指定工作树/3001服务保留。


2026-11-12 chat 01a1c440 拾光Ai 工程恢复完成并释放范围（未提交/合并/部署，保留用户指定工作树/3001）：新故事1219，67素材/76剪辑/21文字图层/五音轨，V1正常导出165.1秒；修复透明图层导出及色彩元数据重建丢字。56相关、类型、99卡、diff/6冻结哈希通过；真实页面播放/刷新、21层图像对照、全片解码通过。Launch1217未改、无付费；文字PNG及旧中断导出状态回收缺口见 docs/qa/2026-11-12-chatcut-shiguang-migration.md。creationAgent已交还01a1cdf8；其文件与UI范围保留。


2026-11-12 chat 01a1c440 抽帧提示移入输入框完成并释放范围（未提交/合并/发布）：usePausedFrameChat.tsx、StoryAgentChat.tsx、功能账本与QA；3001真实位置/图标/取消回退验证，14项测试及类型检查通过，无聊天提交或模型调用。保留用户指定工作树和3001。证据 /tmp/frame-placeholder-20261112/。

2026-11-12 chat 01a1bedb 对象配色二次实测结束并释放范围（未提交/合并/部署）：framePaletteEdit对象色值/比例合同与固定编译、selectedObjectPaletteReference/hook/测试、gallery判断摘要、shared/readChatImageRevisions与QA/账本。157回归、20归属及类型通过。3001底图2062+参考2055，单任务c3bda99c-7ca2-438c-8638-9c2f499b4707→候选2063/960×960，实际0.50686算力；刷新仍可见，原剪辑23/Take1617/音字幕不变。判断层给出绿55/黄30/蓝15，输出仍偏蓝、图像验收未过，未采用或重购。HEX/比例到模型执行的可靠性及生成后视觉核验待继续，不能称完整改图已通。QA docs/qa/2026-11-12-frame-selection-and-reference.md；截图/tmp/frame-object-palette-20261112/page-result.jpg；保留工作树/3001，不重跑该付费任务。

2026-11-12 chat 01a1bedb 配色单图实测结束并释放本轮范围（未提交/合并/部署）：3001抽帧#2060+参考#2055→确认→候选#2062/960×960→刷新保留；实际0.52394算力，仅一张，原剪辑23/Take1617/音字幕保持。framePaletteEdit/路由/hook/持久元数据/计费/恢复/尺寸已接通，145项与类型通过。旧点彩风格夹入仅配色提示词，用户现要求共同调整按对象判断颜色和比例的流程，未继续改图，未写死树绿色；结构化编译方案未实施，原服务4项复查通过。QA docs/qa/2026-11-12-frame-selection-and-reference.md。保留工作树及3001，不重复购买requestId 4f2e0fb0-34d3-4dd8-aa95-fdefea29cb9a。

2026-11-12 chat 01a1bedb 选帧与尺寸本轮结束并释放上述3条占用（未提交/合并/部署）：3001逐帧21.100s→Up直接输入→原素材帧预览960×960，复用#2060/Take1617/修订23；单次抽帧、焦点、@图片和等待取消竞态修复。新增对话改图源尺寸持久锁、即时/恢复候选等比还原、异比例保留提示及采用拒绝；16文件214项、类型、98卡、diff通过，6冻结哈希和视频/剪辑/音轨/账本不变。无新付费媒体。本轮已否决整图配色#2059，森林语义区域/时间范围及正确局部匹配、多帧成片仍未实现；此前#2053是真AI结果但保真失败，旧Pro未知费用/Dev记账缺口未动。证据 docs/qa/2026-11-12-frame-selection-and-reference.md、/tmp/frame-dimension-page-verified.jpg。保留用户指定工作树及3001副本，继续顺序主线程开发。

2026-11-11 chat 01a1bedb FLUX真实提交本轮结束（仅QA/账本记录，无代码编辑/提交/发布）：用户确认0.54算力后，真实3001对话提交FLUX原图编辑一次（f181e6bb-23a1-4818-8e17-781846d01bca），受理unknown无任务号、无新图。免费302日志为空，同端点无图无prompt诊断HTTP500空响应；不能证明原请求未受理或供应商费用0，未重购。50图/10Take/修订23/账本186保持，图像效果与视频升级未完成。 当前3001保留受理不明提示；不要凭0.54旧授权再次POST，先找原任务。QA docs/qa/2026-11-11-cheaper-original-image-edit.md。

2026-11-11 chat 01a1bedb 低价模型切换完成并释放本轮范围（未提交/合并/发布）：302 FLUX Kontext Pro官方原图编辑、0.54算力一致报价、读图编译复用、单次提交及持久回执/恢复接通；7文件182项、类型、98卡、diff与冻结6哈希通过。真实3001第03镜#2046页面显示0.54算力和免重复读图，尚未确认生成、无新增费用/素材。50图/10Take/剪辑23/账本186保持；真实FLUX受理/效果待费用确认后验收，GPT2未提交。QA docs/qa/2026-11-11-cheaper-original-image-edit.md；截图/tmp/flux-kontext-quote.png。保留用户指定工作树与3001副本，冻结文件和主库未动。

2026-11-11 chat 01a1bedb 接续闭环完成并释放本轮文件（feat/chat-i2v-loop，未提交/合并/部署）：接回既有美术导演限定修改→renderGate→MJ/GPT，按内容找图/合并报价/取消/进度预览、首尾帧拆镜、采用primary和导入时长修复。最终7456通过/74原配置跳过、类型/97卡/架构通过。3001副本网页验收报价取消、拆镜提案取消、1617→1616刷新→1617恢复，音字幕/画面项保持、仅新剪辑历史19→21及测试对话，无新付费；真实新媒体效果未验收。冻结文件和test-only preflight未改。QA docs/qa/2026-11-11-chat-i2v-loop.md；主线程审查 /tmp/compound-engineering/ce-code-review/chat-i2v-20261111。保留工作树等待用户下一步。

2026-11-10 chat 01a1bedb 本地完成并释放本轮文件（未提交/推送/部署）：聊天抽帧/仓库通用文件/点彩规则保存并发修复。3000故事1217真实抽帧#2045–2047、文件#1/#2上传/预览/下载SHA/刷新/点击聊天验证；保存微彩点彩世界V03待确认，旧版本与时间线rev18/Take1610保留，未新购媒体。抽帧115项、文件与美术43项、容量增量4项（有重叠），类型/构建77草稿保护/96卡/diff通过。文件仅本地保存解析，任意文件自动外部AI分析因审批拒绝未启用。QA docs/qa/2026-11-10-chat-frame-reference.md、2026-11-10-warehouse-files-pointillism.md。原其他会话改动及既有工作树保留，主仓3000唯一服务继续运行。

2026-11-10 chat 01a1c440 ChatCut Launch Video迁移本地完成并释放文件（未提交/部署）：故事1217迁移前V1/后V2、Timeline16，3视频/58双语字幕/4声音轨5片段原参数迁入；原素材及备份已归档。多轨字幕编辑/绑定/预览/导出、项目画布导出及PNG解码性能修复；174专项、77草稿、最终类型/构建、94卡/diff/env通过。真实3000播放/刷新/历史及1080×1920/30fps/68秒成片全解码、4帧核查通过；原黑场32.87–68秒与未全量下载媒体池/丢失脚本限制如实保留，无付费。QA docs/qa/2026-11-10-chatcut-launch-migration.md。当前3000继续运行，其他会话改动与用户工作树保留。


2026-11-10 chat 01a1c4d0 情绪第三轮本地完成并释放文件（未提交/部署）：章节文字ID与归属校验，章节模块/文字合成图、封面/插图/阅读纹理/画册背景接入；背景报价绑定情绪来源，任务恢复沿用原设定，首次新增章节覆盖后旧图识别修复。15文件323项、工作树类型、94卡、范围diff通过；主仓3000 ready、editing与两组件编译200。25文件哈希核对后定向同步，账本仅更新本卡，其他会话修改保留。QA docs/qa/2026-11-10-creation-emotion-chapters.md。零付费零作品修改；章节自然语言/手机/真实审美仍为缺口。工作树仍用于持续工作，未执行git合并。


2026-11-10 chat 01a1c440 仓库生成反馈本地完成并释放文件（未提交/部署）：additional-web-feature，仅同步本轮前端差异到主仓。warehouseRenderActivity/useWarehouseRenderActivity/WarehouseRenderCards、EditingStudioPage、MaterialWarehousePanel、WarehouseShotGroups/BookMedia、warehouseShotMedia及测试/词典/QA/账本；提交即显示图像/声音/视频占位，账号回执恢复、独立状态查询与原故事完成刷新。27专项、类型、含77草稿回归的构建、94卡/diff通过；3000真实仓库及模拟并发/输入/刷新/切故事/查询失败隔离验证，测试页及假回执已清理，无付费或作品修改。工作树仍供后续迭代，未做Git合并。QA docs/qa/2026-11-10-warehouse-render-feedback.md。

2026-11-10 chat 01a1bedb 仓库工具栏收紧完成并释放：移除标题，镜头胶囊菜单并入唯一工具栏，浮窗方向键隔离。主仓3000验证切组/同项回选/单排41px及移动；7专项、类型/93卡/diff通过。MaterialWarehousePanel、WarehouseShotGroups、FloatingWarehouse、词典/QA/账本；未提交/部署。

2026-11-10 chat 01a1bedb 紧凑时间线本地完成并释放文件（未提交/部署）：工作树 codex/book-video-workflow-20261110，保留供用户继续迭代；StoryboardReviewBoard/ManuscriptSection、StoryboardEditRow/VisualLayerRow、字幕/音频/版本控件及词典。双视图左栏176px，轨道总高约减少35%，图层操作收进名称菜单，播放滚动不遮挡标签。100项、类型、构建、92卡及3000双视图验证通过；主仓仅同步本轮文件，未生成媒体，其他手机号修改保留。QA docs/qa/2026-11-10-compact-timeline-layout.md。

2026-11-10 chat 01a1bedb 冗余清理首批完成并释放（未提交/发布）：storyboardReviewModel无入口30秒planner/类型、其旧专属测试/翻译、StoryAgentChat恒false分支、ShotChatInspector无效prop及测试、QA/账本；相对本轮起点净删202行。89相关/类型/92卡/diff通过，Knip既有727提示未新增；保留逐镜/对话生成、素材数据/历史兼容和其他未提交工作。QA docs/qa/2026-11-10-unused-workflow-cleanup.md。

2026-11-10 chat 01a1bedb 播放闪动/界面精简完成并释放（未提交/发布）：EditingNleWorkspace/storyboardSelectionFollow及测试、StoryboardReviewBoard、StoryboardTimelineRuler、StoryAgentChat/QA/账本。根因是时钟选镜与旧聊天选区反复回拉，改为显式选择只跟随一次；总时长20px红色、移除约30秒一键按钮、退出镜头历史回到对话底部。135项/类型/92卡/diff通过；真实3000播放至64.467秒无新循环错误、退出底部差值0、按钮0与20px颜色验证。临时main诊断已移除，无媒体/音轨/算力变更，QA docs/qa/2026-11-10-playback-ui.md。

2026-11-10 chat 01a1bedb 镜头对话入口完成并释放本轮文件（未提交/发布）：StoryAgentChat/Context、ShotChatInspector、gallery、shotConversation、Storyboard/NLE、两图归属服务与路由、storySync、声音作用范围保护、测试/词典/QA/账本。镜头小框打开双方对话/修改/图片，右侧点击与自然镜号定位一致；新两图落盘后保留稳定镜头来源且不自动采用，旧无归属图折叠保留。157专项、95增量、40最终及类型通过（重叠）；真实3000切镜/选图/本地历史查询/刷新通过，算力25.21未变，无素材改动。旧归属缺失与单镜音量编辑仍有缺口，详见 docs/qa/2026-11-10-shot-conversation-context.md。

2026-11-10 chat 01a1bedb 图像版本卡英文显示完成并释放：BookImageCompositionCard、uiLanguage/messages.json、账本/QA。标题/状态/历史标记/默认要求/结果说明与参数固定文案补齐翻译；3000真实1217书工作区English下V1/V2验证通过，原始创作要求保留。14项测试、类型、91卡和diff通过；未提交/部署，无AI或媒体变更。QA docs/qa/2026-11-10-image-history-language.md。

2026-11-10 chat 01a1bedb 对话改图输入/预览/文字替换完成并释放（main，未提交/push/部署）：StoryAgentChat/Context、mediaChatSession、desktopChatQueue、rerender/useShotImageRender、storyboardImageTask/storyAgent、新chatImageRevision与gallery/choice、EditingStudioPage、字典/测试/账本。154相关测试、主图同步增量80项、类型、构建77草稿保护、91卡校验通过；唯一3000实测报价等待时发其他消息、取消后续处理、2038原图回显并刷新恢复。无新付费、真实时间轴仍15；新GPT/MJ效果仅模拟供应商测链路，待真实生成验收。QA docs/qa/2026-11-10-chat-image-preview.md。

2026-11-09 chat 01a1bedb 图像历史镜号标注完成并释放：shared/bookImageComposition、bookImageComposition服务、BookImageCompositionCard/History/Chat、词典及相关测试/QA/账本。35专项、类型、91卡与diff通过；真实3000图像V1/V2及详情标明第01镜。只读关联投影，原图片/历史不变；无AI调用、未提交部署。QA docs/qa/2026-11-09-image-history-shot-label.md。

2026-11-09 chat 01a1bedb 对话美术/示意流程本地完成并释放全部登记文件（未提交/push/部署）：artSystem/Skill、StoryAgent 对话制作/费用确认、artPreview 跨镜头方案/候选/文字采用、storySync 服务端方案保护、Legnext 回执与并行取回及首尾帧参考修复。311相关测试、类型、构建77草稿保护、91卡与diff通过。3000真实7镜方案/28图9.52算力报价、文字取消、刷新保留与仓库查看通过；单镜改图2.86/视频7.10报价取消通过；没有新付费媒体提交，两次文本规划约0.50算力。用户已明确采用#2038，第02镜旧2030–2037退仓保留。迁移真实画质/视频效果未验收、音频节拍未分析、13秒镜头当前视频报价8秒、视频完成问答刷新续接仍有缺口，详见 docs/qa/2026-11-09-conversation-art-system.md。

- 2026-11-09 chat 01a1bedb 对话声音编辑与视频生成解阻本地完成并释放文件（未提交/push/部署）：EditingStudioPage/StoryAgentChat/队列按书视频区分上下文；timelineMedia声音窄命令支持音量、静音、淡入淡出并记录原话子版本；StoryboardReviewBoard/reviewModel/逐镜生成自动准备本镜完整帧，合并算力确认、取消旧裁图与封面门槛。156专项、类型/构建77草稿保护、90卡账本及diff校验通过。3000真实书页音乐指令打开原整书入口；视频音量修改创建V08.3后恢复V08.1（25%），旁白/字幕不变。第02镜原补图任务已取回4图，未重复购买，未新增VideoTake；完整付费视频及生产/MySQL仍未验收。302 MJ原图edits/局部modal已查官方文档，尚未接入。其他未提交工作保留。QA docs/qa/2026-11-09-sound-chat-video-flow.md，截图 outputs/sound-chat-video-20261109/sound-chat-final.png。

2026-11-09 chat 01a1bedb 旁白字幕节奏与全片配乐完成并释放本轮文件（未提交/push/部署）：bookVideoCreation/shared、publishingVideoStoryboardPersistence/videoWorkflow、bookVideoAudio共享规划与服务、离线对齐脚本、配置/测试/账本QA。分镜入口自动匹配整书录音、0.9倍保调慢放加停顿、13段字幕同步与全片配乐；真实1217当前视频V8源分镜V2，7镜64.466667秒，派生16/17复用，旧V6声音15/14及原稿原图保留。76项、最终24项/类型/构建77草稿保护/88卡通过，真实3000完整回放至64.467秒，音频边界误差≤0.03秒；无付费调用。Python/Whisper/FFmpeg为本机已配依赖，生产未验收；详见docs/qa/2026-11-09-book-video-audio-pacing.md。其他手机号登录会话改动保留。

2026-11-06 拾光算力只读流水（`4d824576`，分支 `feat/shiguang-compute-statement`，待审，未合并、未部署）：`POST /api/shiguang/compute/statement` 复用余额鉴权，只返回本人预占、结算和释放。触达 `server/db.ts` 只读导出、`server/repositories/computeLedger.ts`、`server/services/computeLedger.ts`、`server/_core/shiguangComputeBridge.ts` 及测试和功能账本。6 项桥测试、类型检查和功能账本通过。未改 `.env`、价格或退款。

- 2026-11-09 素材提交前失败恢复完成并释放（未提交）：useMaterialCapture及新增hook测试，只对尚未上传的新批次解锁读取/暂存失败，未知请求保留原锁定与幂等。32项相关/类型通过；既有6份原件真实3000读取与SHA/Range验证通过。QA见2026-11-09-mobile-import.md；按用户要求不再尝试镜像，不占合并部署窗口。

- 2026-11-09 素材极简布局完成并释放（未提交）：素材区改输入栏双图标，移除长说明/重复入口，返回聊天与系统分享移至原更多操作；MOV误选短提示，未改变素材生成或原件。触达MobileCaptureAttachments/MobileCaptureChatView/MobileChatView/MobileCompanionActions、materialCaptureDraft和测试/账本。48项相关测试及类型通过，真实浏览器图标选文件/分享展开/返回聊天通过；QA见2026-11-09-mobile-import.md，未付费/部署。

2026-11-09 chat 01a1bedb 书页简化第一步完成并释放：按用户截图移除文字版、分镜版、作品版本与转换三个按钮及展开表单；仅ChapterWorkspace/测试mock/账本/QA，原稿历史保留。3000截图核对、12专项、类型、88卡通过；未提交/部署，后续交互按用户逐步确认。


2026-11-09 双稿件与视频版本完成并释放（chat 01a1bedb，main e75430bd）：章/节文字稿与场/镜分镜稿独立版本、用途驱动互转预览/采用、历史恢复、来源/作者/时间及视频剪辑快照导出。旧视频留档与新方案替换同事务。169专项、类型、88卡账本、草稿保护构建及3000入口实点通过；真实模型/MySQL/触屏未验收，未付费生成/push/部署。工作树分支已清理，其他会话脏文件保留，合并窗口释放。QA docs/qa/2026-11-09-book-video-workflow.md。


- 2026-11-09 回形针用途提示完成并释放（未提交）：MobileCaptureAttachments 原按钮下标“素材”，展开区说明图像/录音/文字整理为新故事并保留原件，不增加按钮。14项既有测试通过；用户确认手机文本到电脑本地可见。QA见2026-11-09-mobile-import.md，不占合并/发布窗口。

- 2026-11-09 手机导入修复本地完成并释放（未提交）：回形针单击打开文件选择，保留录音/分享；目标列表标当前故事与创建时间区分同名独立故事。42项相关测试、类型通过；Chrome真实filechooser及导入表单通过，自动选文件受扩展权限限制，手机上传待复验。触达MobileCaptureAttachments/MobileChatView/MobileCompanionActions、测试、词典与账本；详见docs/qa/2026-11-09-mobile-import.md。未改真实故事、未付费或部署。

2026-11-09 手机一键实时听写完成本地实现并释放（main 50f4c97a，未push/部署）：原位话筒单击启动浏览器识别，中间文字进入输入框、结果去重追加草稿、停止/错误保留已识别内容，卸载拒绝迟到结果；无API时自动启动旧录后转写兼容，失败只显示短提示。78相关+26架构测试、类型/86卡通过；主仓3000隔离页模拟识别实点单击/实时文字/末次修正/停止恢复，临时文件已删，无付费调用/业务写入。iOS/Android真机识别、系统分享仍待验，截图旧豆包403/302 500未修复。QA docs/qa/2026-11-09-mobile-live-dictation.md。

2026-11-09 本地页面补验完成并释放（main，证据提交 71fd6cb8）：浏览器已可用，手机素材原文/整理稿展开、同故事聊天收起重开、视频分镜稿与剪辑预览第03镜往返通过；四张图片加载成功，两页无捕获的控制台error。已恢复书稿界面，无付费调用/故事内容修改；功能提交9d9a75c2及本轮证据均在本地main，未push/部署。真机录音/系统分享/真实供应商失败恢复/生产MySQL仍未验。详见docs/qa/2026-11-09-other-worktree-integration.md。

2026-11-09 其他工作区验收完成并释放（main，提交 9d9a75c2，未推送/部署）：手机素材网页代码已在main，手机聊天重开保留会话，MJ已完成但取回失败保留原任务，分镜稿显示最新视频失败原因；用户明确选择维持无任务号超时自动释放规则，旧预占改动未合。273项相关（2项提权隔离复跑）、118恢复/发布回归、77草稿安全、类型/86卡通过；3000手机入口及模块编译HTTP200。Work设置禁用浏览器自动操作，真机/真实付费/生产MySQL未验，未清理其他会话工作区。QA docs/qa/2026-11-09-other-worktree-integration.md。

2026-11-08 书稿标题、场镜/视频与来信发布准备完成并释放（main，待部署）：dbdd25b4 已提交且推送 origin/main；隔离完整测试6848通过/73跳过、类型/构建/86卡/差异门禁通过，热点 StoryboardReviewBoard 已抽出 StoryboardManuscriptSection 保持原交互。打包前确认101个源码文件与提交一致，174项产物在 /private/tmp/book-overview-release-20261108/，版本3fb2627c-3f06-472c-a481-94f4b9e296bd。生产 SSH 在密钥交换前连接关闭，本机及浏览器 HTTPS 同样连接中断，未能只读预检或部署，未碰生产文件/配置/库；恢复连接后先核对当前生产清单、保留旧资源并部署 dbdd25b4，禁止无基线直接覆盖。无其他会话改动或本地素材被提交。

2026-11-08 场/章编号字号完成并释放（main，未提交/部署）：BookBlockCanvas 的场/章及导入章编号统一26设计像素，位置与层级沿用原样；53项现有回归、类型及3000场字号截图通过。证据见 docs/qa/2026-11-08-book-outline-overview.md。

2026-11-08 场镜/章节层级与概览完成并释放（main，未提交/部署）：chapterBlockTree/bookBlockLayout/bookBlockSelection/BookBlockCanvas、新增bookOutlineSummary、bookStoryboardPreparation、对应测试/词典/账本/QA。统一父子转换和排序、真实内容统计与展开参考图、新生成场展开/镜头收起；150专项+77草稿安全、类型/86卡/差异检查通过。3000实点7场7镜及第三镜3图加载，当前书稿仅通过正常控件保存折叠状态，原文媒体顺序不变，无付费生成。证据 docs/qa/2026-11-08-book-outline-overview.md。


2026-11-08 来信日期/精简展示完成并释放（main，未提交/部署）：按用户要求删除书稿列表、摘录和来源说明，后台选材不变；页头公历/农历明确，旧信阅读与翻译输入对经核验的“今天九月最后一天”补农历标签，生成上下文区分两种历法，原存档不改。51项相关测试、类型、86卡、差异检查及3000实际页面通过，无付费调用。释放 dailyLetterCalendar、emotionDailyReference302、来信桌面/手机/正文、翻译、词典与账本；QA docs/qa/2026-11-08-daily-letter-calendar.md。

2026-11-08 每日来信创作读取修复完成并释放（main，未提交/部署）：修正空章节污染正文日期、最近正文优先选材及 who=u 旧消息日期；桌面/手机共用当前可读书稿与旧信来源回执，明确凌晨旧信早于晚间保存，来信专用留言不再误称全站无内容。59项相关回归、12项最终定向复跑、类型/86卡/差异检查通过，3000实测11月6日分镜正文与日期；未付费生成、未重写历史信、未开启长期采集。释放 dailyLetterWorks/emotionDailyReference302/emotionDailyLetters、来信路由与桌面/手机/共享来源展示、stories、语言词典及账本。QA docs/qa/2026-11-08-daily-letter-writing.md。

2026-11-07 同一视频双视图与自动剪辑修订完成并释放（本对话，main，未提交/部署）：BookVideoWorkspace、EditingStudioPage/EditingNleWorkspace、StoryboardPanel/ReviewBoard、新逐镜表；visual persistence/timelines、creationAgent 时间轴保存、videoEditHistory、VideoVersionHistory及测试/QA/账本。正式镜头共享稳定编号与时间排序、每镜生成菜单、同控制器切换，候选确认门保留；剪辑CAS原子留存最近30状态，不修改成品组合。258项/19文件、类型、86卡、差异检查通过，主仓3000真实第03镜选择→Preview03/00:16及三参考图、三项生成菜单、候选返回均通过。修正旧镜头视频列表缺省和隐藏返回文字框高度问题。未改真实时间轴、未购买媒体；整版恢复与生产MySQL实测仍为缺口。QA docs/qa/2026-11-07-unified-video-storyboard.md，截图 outputs/unified-video-20261107/。

2026-11-06 视频宽幅分镜稿完成并释放（main，未提交/部署）：BookVideoChat/test、BookVideoWorkspace/test、bookVideoReviewDraft、EditingStudioPage、spine-bridge.test及QA/账本。视频默认展示逐镜稿，聊天原入口直达，同一草稿会话；原剪辑/Preview另视图保留，切换不生成/采用。83专项、类型、主仓3000实页及草稿切换/取消通过；7镜60秒、4书图与旧画面可见，候选V3仍ready/revision4。截图outputs/launch-video-storyboard-20261106/video-workspace-wide-storyboard.png，QA docs/qa/2026-11-06-video-wide-storyboard.md。

2026-11-06 通用分镜稿与图片继承完成并释放（main，未提交/部署）：原视频对话增加默认先整理分镜稿选项，完整模块连续分组、原子版本保存与干净书页接收；跨格式/发布版本继承生成画面及人工首尾帧，折叠图数可见。180专项、类型、85卡及差异检查通过。故事1217实际V3已生成7镜60秒待确认预览，13段台词逐字相同、4书图+旧画面2010可见；修复整片文本90秒超时与误报，未购买媒体、未采用正式视频。进度Page sequence10，QA docs/qa/2026-11-06-reusable-book-storyboard.md；配音会话修改保留。

2026-11-06 有声书男女声选择完成并释放（chat 01a1b107，main，未提交/部署）：用户认可豆包女声温柔小雅/男声温暖阿虎，BookModuleConvert新增选择、默认女声，切换重报费用；bookMedia/storyNarration/shared映射绑定签名并保留未知防重，时间轴全局配置不变。77项相关测试、类型、84卡及3000真实选声/报价验证通过，无新增付费或书稿写入。QA docs/qa/2026-11-06-audiobook-voice-choice.md。

2026-11-06 launch video真实分镜稿已保存并释放原对话范围（main，未提交/部署）：章节9版本110为7场7镜，原23模块与4图完整保留，模块13改画面描述，版本108可恢复。真实持久结构/13段台词/1与3图归属、浏览器重开截图及84卡验证通过；Page修订8和实验md/json同步。V3方向记录42f2cdf8已保存，逐镜预览两次请求均被文本超时或配音热更新中断，仍proposed/revision3、无preview，未adopt；原正式镜头完全不变。恢复须等服务稳定和原claim到期后沿同记录继续，勿新建重复方案。声音已转独立对话01a1b107继续。QA docs/qa/2026-11-06-launch-video-manuscript.md。

2026-11-06 302正式旁白续修完成并释放（main，未提交/部署）：storyVoice302/storyNarration/storyAudioImport及测试，本地TTS配置和示例、账本/QA与实验文档。MiniMax Speech 2.8 Turbo女性有声书音色真实一次生成成功，故事1217资产8、43.668秒、0.06算力已结算；原书章节9版本108保留，未采用时间轴。80专项、类型、完整MP3解码/本地206读取及Page音频更新读回通过。原OpenAI上游500未宣称修复；本机Tingting试听已弃用。详见 docs/qa/2026-11-06-302-minimax-narration.md。

2026-11-06 launch video 分镜实验完成并释放文档范围（未提交）：个人Page https://chatgpt.com/space/page_0e014f713e608191acd65cef0fdcdc01 及 docs/brainstorms/2026-11-06-launch-video-storyboard-experiment.md/json 已记录7场7镜60秒、23模块全去向与待确认项；20非空模块精确覆盖、13段旁白原文、章节9版本108及正文hash未变。用户新增授权可花少量算力后，在线Alloy旁白仅提交一次（operationId ad3a11cc-e2e2-4590-b667-34b0034aca0c，报价0.06），上游HTTP500，本地账本actualCostMinor=0/hold released，未重试；另生成免费Tingting本机60秒节奏试听于 outputs/launch-video-storyboard-20261106/，已上传Page附件。Page图文/附件已读回及浏览器核对。未采用新视频、未改真实书稿、未部署。用户新建格式对话01a1b0d8-8b48-7c30-99de-3d1a16469158已完成本地实现与629项相关验证，精确音乐入出点仍待接入；本原对话只维护上述实验文稿，没有修改该对话代码。

2026-11-06 书稿章/节/场/镜头格式本地完成并释放（main，未提交/部署）：chapterBlockTree、ChapterTextModules、BookBlockCanvas、bookBlockLayout/Selection、shared/bookWritingStyle/Numbering、bookStoryboardModules/bookVideoSource及规划接口、测试与账本。原菜单新增真实场/镜头子树，移动/折叠携带全部图文音频，编号随位置推导、标题与ID不变；章/节及微信目录保留。显式镜头一镜一行优先转视频，旧第N幕路径保留；归属不完整明确拒绝，音乐仍沿用整片顺接，逐镜音轨入/出点待接入。84文件626项+新增3项定向复跑累计629测试、类型/84卡/差异检查通过；主仓3000纯内存实际拖动二场三镜→一场二镜、两图/台词展开、重开、整场折叠和菜单通过。未改真实故事、未付费生成、未push；临时验证文件清理，其他会话脏文件及原对话brainstorms保留。QA docs/qa/2026-11-06-book-scene-shot-modules.md。

2026-11-05 本对话书稿/视频汇总发布完成，main/生产发布窗口已释放：42ee3e29已push并上线book-video-20261105；前端版本b705715c-e7be-4c3b-83b6-94a5417a5966。6733测试、类型/构建/83卡/41迁移基线通过；175产物哈希、正式HTTPS/ready/mysql/required与发送平台菜单实点通过，保留旧资源和dist备份。未改生产配置/数据库、未付费生成；其他会话4份修改与outputs保留，MySQL集成未配置不算通过。无本轮临时worktree/分支。QA docs/qa/2026-11-05-book-video-release.md。

- 2026-11-04 自动字幕与生成中预览完成并释放（main，未提交/部署）：timelineSubtitleEditing/publishingVideoStoryboardPersistence、shared/generatedSubtitles、ShotPreview/previewPlaybackModel及相关测试/QA/账本。确认方案自动按台词与绝对帧初始化正式分段字幕；人工改字/删空/撤销/legacy保持权威，失败可幂等续做。复用走带，Preview随镜头显示描述、静帧与已有字幕。82专项（含FFmpeg一致性）、76草稿安全、类型、81卡账本与环境通过；真实launch video第1至7镜预览通过，原3条字幕未改，无付费生成。QA：docs/qa/2026-11-04-auto-subtitles-preview.md。

- 2026-11-04 聊天底部留白与状态收拢完成并释放（main，未提交/部署）：StoryAgentChat、desktopCompanion.css、新增ChatCompanionStatus、BookVideoChat及QA/账本。保留Logo/输入框尺寸与位置，透明区域多出约24px聊天空间；状态单行4.2秒轮换、220ms渐变，视频进度复用同一行，错误/确认和排版详情保留。30项回归、类型、81卡账本通过；真实模块定位/进入聊天/Esc回全文及无业务模拟动画验证通过，无付费/发送，临时验证页已删。QA：docs/qa/2026-11-04-chat-status-spacing.md。

- 2026-11-04 发送平台入口恢复完成并释放（main，未提交/部署）：BookSendMenu/ChapterWorkspace、新增BookPlatformShareDialog/bookPlatformExport及测试、publishingCoverExport及测试和账本/QA。现有发送按钮选择小程序/朋友圈/其他平台，保留文章链接；先保存当前稿，平台文案及全套配图独立导出，不自动改稿或发布。36项专项、76项草稿安全、类型、81卡账本及环境门禁通过；真实6图朋友圈1080×1080、小红书1080×1440预览通过。小程序本机未启用，显示禁用态，未改开关/付费/发送。QA：docs/qa/2026-11-04-book-send-platforms.md。

- 2026-11-04 本地白屏修复完成并释放（main，未提交/部署）：server/_core/vite.ts先求值函数配置再创建嵌入式Vite，恢复client目录、别名和插件；新增配置接线测试先红后绿，19项专项、类型、81卡账本及env:check通过。原白屏标签刷新后《launch video》聊天/正文/6图正常，发送菜单实点通过；用户稿件未编辑，未触发生成，主仓仅3000服务。QA：docs/qa/2026-11-04-local-editor-white-screen.md。

2026-11-04 书稿编辑与图文分享已上线，释放main合并/生产发布窗口：0db079d4已push，release=book-editor-20261104，manifest=/opt/Drinking-Time/dist.release-book-editor-20261104.json，前端be19c96d-5a0a-4ad9-a4be-8fd132be34b6；175产物、HTTPS页面/JS/CSS/公式字体、ready/mysql/required通过。已含本轮Logo/聊天布局、跨模块选字、改写采用、LaTeX/生成格式、全文定位、图片导入、共用标题、快捷按钮精简/说明位置及发送图文；未包含其他会话视频/分镜增量。148原变动文件按审核三方结果保留，主仓类型通过，临时worktree/分支/stash已清理；备份与源码包/private/tmp/book-editor-release-20261104，生产回滚dist.bak-book-editor-20261104。配置/数据库未改，正式站入口实点通过，无付费请求；10项全量剩余失败在原基线复现，详见docs/qa/2026-11-04-book-editor-release.md。

2026-11-04 书稿发送及图片分享本地完成，释放相关文件（未提交/部署）：ChapterWorkspace/ChapterWriting/ChapterTextModules接入视频按钮右侧发送菜单，ArtworkShareDialog/SharedArtworkPage与artworkShare增加连续图文阅读快照；原权限、重编码、幂等、撤销、保存CAS及投递开关保留。43项分享专项、76项草稿安全、类型/构建、80卡账本和差异检查通过；主仓3000真实文章6图预览通过，未创建真实链接、向他人发送或调用付费模型。后续发布须同时包含前后端；QA docs/qa/2026-11-04-book-send-menu.md。

- 2026-11-04 修改说明位置调整本地完成（未提交/部署）：释放ChapterWriting/ChapterWorkspace及QA/账本；修改说明原折叠项紧接版本按钮，保留草稿/自动保存/CAS与正文间距。21项章节回归、类型、80卡账本和diff检查通过；主仓3000实点展开/收起与同排位置确认，未改用户正文或说明。QA docs/qa/2026-11-03-book-change-note-position.md。

- 2026-11-03 书稿两个快捷按钮已移除（本地未提交/部署）：释放ChapterWorkspace/BookMusicInsert及QA/账本。按用户要求去掉生成图片与添加音乐按钮，音乐聊天弹窗及模块图片转换保留；36项相关、类型、80卡账本与3000真实页只读核对通过。QA docs/qa/2026-11-03-book-shortcut-removal.md。

- 2026-11-03 故事与书稿标题统一本地完成（未提交/部署）：释放 PublishingDraftWorkspace/PublishingImagePack/ChapterWorkspace/ChapterWriting、StoryTitleInput/StoryAgentContext 及测试/QA/账本。桌面书稿与聊天共用storyTitle和改名接口，自动/回车/失焦保存，无新增按钮；118项相关、76项草稿安全、类型/构建、80卡账本通过。临时页双向同步/失败重试、真实用户页两处launch video只读核对通过，未改真实故事；QA docs/qa/2026-11-03-book-story-title.md。

- 2026-11-03 生成正文格式修复（本地未提交/部署）：已释放 textDraftHistory/textDraftPrompt/writingTechniqueLibrary/writingCompanion、shared/textDraftHistory/bookLatex/bookTextFormat、TextDraftVersions、BookMathText/StoryAgentChat 及测试/QA/账本。书稿新生成从源头规范LaTeX加粗/标题，旧Markdown仅阅读兼容；137项专项、76项草稿安全、类型/构建、80卡账本与3000内存页编辑/撤销/跨块选区通过。未改用户真实稿、未刷新旧页、未操作剪贴板/购买生成。QA：docs/qa/2026-11-03-book-text-format.md。

2026-11-03 书稿粘贴/拖入图片本地完成并释放文件（未提交/部署）：新增BookImageImportBoundary/bookImageImport/bookImageInsert接入ChapterTextModules，原素材导入API入库、光标拆段/拖放落点、多图顺序、部分失败、一次撤销及scope/原文校验。74项相关+新增弹窗边界后5项复验、76项草稿安全、类型/前端构建/80卡账本通过。原生PNG粘贴及双文件drop事件浏览器通过，Finder原生拖入待验。未改用户正文/真实上传/付费请求，临时页及素材已清理；剪贴板恢复/只读核对被自动审批拒绝，已停止，可能保留测试PNG。QA docs/qa/2026-11-03-book-image-import.md；截图/tmp/book-image-import-20261103.png。

2026-11-03 无模块定位全文本地完成并释放上述文件（未提交/部署）：无选择显示“已定位：全文”，空白/Esc清模块及文字选区，修失焦迟到select重新选中旧模块；聊天取当前未保存全文，桌面接口支持200000字符。105项专项、类型、79卡账本及临时真实编辑器浏览器验证通过，无付费调用。用户真实页正在编辑且有版本保护提示，未刷新/恢复/声称草稿已保存。QA docs/qa/2026-11-03-book-fulltext-context.md，截图/tmp/book-fulltext-context-20261103.png；临时页/源码已清理，其他修改保留。

- 2026-11-03 书稿LaTeX公式显示（main本地未提交/未部署，文件释放）：ChapterTextModules/BookMathText/bookLatex、bookBlockLayout/Canvas与选区接入阅读公式/点击源码，多行公式分块与实际高度保护，KaTeX及字体本地打包。89项模块专项、76项草稿安全、类型、前端临时目录构建、79卡账本及diff通过；同一3000内存页公式显示/编辑/跨段复制/粘贴/撤销实点通过，临时页已清理。用户故事未改，无付费调用，纳入今日待发布内容；见 docs/qa/2026-11-03-book-latex.md。

- 2026-11-03 聊天改写一键替换（main本地未提交/未部署，文件释放）：StoryAgentChat/Context、伴写服务/路由、ChapterTextModules 与新 bookRewrite 辅助模块新增结果末尾单按钮；发送时固定目标，显式点击替换、原文变化拦截及原撤销/CAS保留。91项专项、76项保存安全、类型、78卡账本和diff检查通过；同一3000内存测试页实点替换/撤销/改文拦截通过，临时页已清理。无付费调用、未改用户故事；真实模型遵循质量待用户新一轮对话，旧回复不追补目标。见 docs/qa/2026-11-03-book-chat-rewrite.md，纳入今日待发布内容。

- 2026-11-03 跨模块文字拖选（main本地未提交/未部署，文件释放）：ChapterTextModules/BookBlockCanvas 接入跨段精确选区，复用原多模块拖动、整组缩放及右键合并，支持复制/剪切/粘贴/替换与撤销，不增常驻按钮。11文件86项模块测试、7文件76项保存安全回归、类型、77卡账本及浏览器验证通过；主仓3000已生效，未修改用户正文、无付费请求，保留其他会话修改。纳入今日汇总版本；见 docs/qa/2026-11-03-book-cross-module-selection.md。

- 2026-11-03 聊天Logo放大与位置纠正（main本地未提交/未部署，文件释放）：StoryAgentChat/desktopCompanion.css/StoryLogoMenu 保留放大效果；按用户最新要求恢复输入框上方原位，维持原62px行高并收紧顶部间距。9项菜单/头像测试、类型和diff检查通过；浏览器本轮连接不可用，待页面复验。上一版底部位置的截图和223.5→207px测量已作废。待今日汇总版本；见 docs/qa/2026-11-03-chat-composer-layout.md。

- 2026-11-03 文档07双仓死代码首批（本地未提交/未部署，文件释放）：Web删除无人调用WuxingMotifIcon；原生删除旧backendApi、专用测试及2项死配置，共449行。Web27项/类型/77卡通过；原生类型通过，1632项通过、1项既有二维码权限期望失败（未改该权限）。详见07清单，兼容/恢复路径及其他会话修改保留。

- 2026-11-03 文档07导入目录精简（main本地未提交/未部署，文件释放）：server/repositories/wechatBookImport及server/services/wechatBookImport的目录回执改为账号+当前页批量窄读，50本页50次查询降为1次；保留单本幂等和删除回执。24项专项、全项目类型、77卡账本及diff检查通过，无真实付费/用户数据修改/生产操作。

2026-11-02 视频经济单条本地完成并释放：shared/shotDirector、viduSingleVideo、videoGen/videoJobs/mediaBillingRecovery/videoPromptEngineering、creationAgent视频路由、CreationEditorContext、StoryboardReviewBoard/Matrix/reviewModel及对应测试。默认Vidu单条720p，5秒1.08算力；保留MJ四条8.08、首尾帧和免费本地动画。78项/类型通过，真实UI模型报价切换通过；未付费验证供应商出片、未提交/部署。QA docs/qa/2026-11-02-video-economy.md。

2026-11-02 微信扫码与可选迁移本地完成并释放：AuthEntryPanel/WechatCodeLogin、AppRouter、MobileMePage、webLogin/oauth与新出码/提示组件；原生storyDesktopAccess、drinkingTimeBridge及确认页。单入口扫码确认→正常网页→有未迁移故事才问，跳过不阻挡，原稿保留。Web81项/原生38项、询问路由19项复验、临时MySQL跨仓、两端类型/Web构建（76草稿安全）、77卡账本通过；虚构预览已清理。未提交/部署/改运行配置，真实扫码与云桥未验收，保持observing/partial；两仓他人修改保留。QA：docs/qa/2026-11-02-wechat-qr-login.md。

2026-11-02 微信体验码补图收工（未提交/部署）：用户提供临时二维码已原样接入原设备弹窗，标注11月9日前有效；浏览器完整展示、首页3项回归/77卡账本通过。释放WechatEntry、ShiguangLandingPage/CSS、public二维码与QA/账本。未改登录/导入服务，后续用户更新码。

2026-11-02 微信登录后选择导入本地收工（未提交/部署）：原设备弹窗新增微信区块，单微信登录后选择/跳过导入，原稿保留，章名映射折叠标题，私有图片与幂等事务。123项Web、33项原生、1项真实临时MySQL跨仓、75项草稿安全、类型/构建/77卡账本通过；真实体验码与云桥仍缺，partial。释放AuthEntryPanel/WechatCodeLogin、landing/router、MobileMePage、导入新文件、server入口/authority client与来源类型；原生bridge/desktopAccess文件也释放。QA：docs/qa/2026-11-02-wechat-book-import.md。保留所有他人未提交改动。


2026-11-02 MJ不付费续查完成（仅QA/账本，无业务代码修改）：成功与49%旧任务同为V7 Draft，不能以换版本保证恢复。另在临时副本复现模块已受理超时后无恢复按钮、关闭重开丢失任务状态的两项失败测试；需接管BookModuleConvert/storyAgent及测试才能修复，用户此前只放行imageGen路由，故未动受保护文件，等待协调。未付费、未换模型、未部署；证据见midjourney-routing QA续查节。

2026-11-02 MJ路由续修已上线并释放imageGen.ts/test及发布窗口（未commit/push）：授权单次1.36线上验收404，余额仍3.86；首轮遗漏旧.cn网关兼容，已修旧/自定义网关沿用/mj/、文档新网关按速度分流，保留其他助手重试/冷却/退款与回执恢复。精确快照267项测试、类型/构建通过；后端mj-legacy-gateway-20261102，115产物/PM2/HTTPS/readyz通过，前端仍6dd8d506、配置不变。旧MJ任务49%和原上游过载未解决，不能声称真实出图通过；未再次提交或换模型。QA：docs/qa/2026-11-02-midjourney-routing.md。

2026-11-01 晚间网页整合发布收工：`ede75c81` 已 push main 并于 20:54 部署电脑/手机 Web；6223 项全量测试、类型、构建、76 卡账本及 40 项迁移校验通过。生产 117 文件、HTTPS 页面/资源、版本标识、401 素材权限与 MySQL readyz 验证通过；备份 `backups/web-all-20261101-r2`。首次裁剪依赖缺 Vite，自动回退后改为完整锁定依赖，启动成功。本机线上浏览器受连接关闭限制，未宣称线上点击验收通过。主仓提交与发布窗口释放；原生小程序未上传或提审。证据：`docs/qa/2026-11-01-web-all-release.md`。

2026-11-01 GPT备用与标准核对完成（未提交/未部署）：BookModuleConvert及测试、imageGen及测试、storyAgent可选GPT2参数/报价守卫及路由测试已释放。MJ默认不变，显式GPT2单图预估2.86算力；虚构1216图片1990真实出图、插入、刷新保留通过。170专项/25提示词/类型通过；音乐新编曲标准尚未接入，详见web-button-acceptance QA。


- 2026-11-01 持续对话浏览器验收完成并释放文件（main本地未提交/未部署）：修空正文占半屏，以及promptLineageMigration旧稿重建删除新手机聊天/生成收据。触达MobileMemoryFollowupChat及其测试、promptLineageMigration/Store、storyConversation.mobile及MySQL worker/test；161项Web专项、5项临时MySQL、类型/76卡通过。虚构#1215手机发送→电脑刷新→手机重开、追加断线后恢复同步实测通过，最后两轮均generationAttempt=1。素材范围修复按文档07成果实点复验；原生每日问/采访61项仅本地测试，未真机/部署。QA：docs/qa/2026-11-01-conversation-exploration.md。

- 2026-11-01 文档07素材范围修复（本地未提交，文件释放）：useMobileConversation/MobileChatView/MobileCaptureAttachments 按当前故事展示已完成素材，保留账号任务、收集模式、深链接与分页。39项回归、类型、76卡校验通过；本会话浏览器工具禁用，未实点复验。见 docs/qa/2026-10-31-web-material-capture.md 追加节。未部署。

- 2026-11-01 文档07旧分析链清理（原生main本地未提交，文件释放）：chatInterview/index.js 删除144行未调用分析链，cloud-function.test.js 删除1条纯旧策略测试；类型及1618项全量测试通过，当前单次模型请求回归保留。未部署；见原生 docs/handoff/2026-11-01-conversation-exploration.md。

- 2026-10-31 精简与上下文导航（未提交）：memorySpace 联系人移除两项无用封面读取，书架独立读取并行；新增 feature:context 及 AGENTS/README 定向导航。34 项测试、类型检查、73 卡校验及 diff --check 通过。未部署、未改用户数据，文件已释放。

- 2026-10-30 `6dd749ec` 10/29四处bug修复已提交main、push、部署：书稿模式生成新版本自动写入章节（有未保存修改则打开对照）、不再误报未保存；过期且无302任务号的封面任务可重提；内联重载脚本移至/stale-module-reload.js、connect-src加入媒体源；聊天回复只剥整段成对引号。仅从混合文件里分离本轮hunk，主仓他人改动未混入。4个构建文件变化，生产109文件校验、38迁移一致、readyz通过；manus-runtime内联脚本仍受CSP限制（未改）。ChapterWorkspace/PublishingDraftWorkspace/publishingDraft/securityHeaders/writingCompanion及4张账本卡已释放。

- 2026-10-30 `0e024f2b` 微信注册赠送改为5算力已提交main、push、部署：仅改 WECHAT_REGISTRATION_GIFT_MINOR（2_500_000），幂等键v1不变，网站登录5算力不变，不回填已有账号/账本。仅 dist/index.js 变化，生产108文件校验、38迁移哈希一致、readyz通过。accountIdentity、微信/网站赠送测试及账本两卡已释放。

- 2026-10-29 `1b79fb89` 用户总览说明文字已提交main、push、部署：累计消耗不含预占、已扣款异常流水计入、历史未验证行不计入注册/待确认数、账单打开后滚动。仅3个前端文件变化，生产108文件及公网哈希校验通过。AdminUserOverview及测试、admin-user-overview账本卡已释放。

- 2026-10-29 文档07精简线收工（01a171f5，main，未提交/未部署）：8个消费者直接使用 shared/bookImageBlock 后移除单行导入桥；.env.example 视频路径对齐现有 turbo 默认。9文件52项、类型/72卡账本/diff检查通过；Knip仍有既有候选。保留媒体修复和全部原数据；七项调用/删除门槛追加原07清单。新发现仓库底图GPT报价与单参考FLUX分支不一致，已记publishing-workspace缺口，未改热点服务。导入、配置样例与账本编辑范围已释放。

- 2026-10-28 晚间 `401a1f20` 今日网页整合已提交main、push、部署：书页/仓库/格式自动保存与更新接收，充值兼容及提示词。全量6008项通过；临时MySQL配置纠正后相关失败复验通过；生产108文件校验、正式站格式保存重开通过。发布窗口释放。

- 2026-10-28 电脑导航本地调整完成（未提交/未部署）：书、视频、回忆、仓库；新书/仓库水彩图标，保留图片能力与悬浮仓库。18项测试及类型/账本检查通过，导航相关文件已释放。

- 2026-10-27 `93ec6ca7` 书架插画、电脑拖动/撤销与故事回收站已合 main、push、部署；生产99文件校验，两端回收站读取通过，保留线上章节/登录增量。发布窗口释放。

- 2026-10-14 `c06e03a8` 分享权限与作者确认改写候选已合本地 main：文字/图文双入口、同事务权限校验和独立承接；全量5384项、真实MySQL并发2项、类型与构建通过，未部署。分享与文字历史相关热点已释放；见 docs/qa/2026-10-14-share-permissions.md。

- 2026-09-15 页签统一名称与最大化小鸟 favicon：`89dd055` 将拾光/纳音页签名称统一为 `Drinking Time - Analysis Engine`，小忆头像裁去约 15px 透明边距后铺满 128px 画布；测试站仅原子替换前端入口、主 bundle 与新图片，公网 health/readiness 和文件哈希通过，后端未重启。备份 `/root/dk-shiguang-favicon-title-20260915-2218`；正式站保持 No-Go，未改证书、数据库或服务。

- 2026-09-15 拾光家忆桌面插画工作区与页签小鸟已落地主仓 `00955e5`，架构守卫随 `48b678f` 修正并通过 517 文件／4506 项全量测试、TypeScript、构建、迁移基线、功能账本和环境门禁；测试站已显示“拾光家忆”与小忆水彩小鸟 favicon。正式站只读预检发现证书过期且服务端落后主干 415 个提交，未执行生产拉取、迁移、重启或证书修改。

- 2026-09-11 手机 Web 三页重做 + 微信首个流程对齐：故事/聊聊/我三页与新导航、五种外形、认可造型进聊天、写正文时面板让位、收起档读完长回答、存入故事（来源＝故事正文，真实故事端到端验收通过）；微信端不自动展开、键盘一次发送、收起档可见思考与回答。触达 mobileWorkspace/**、nayin 主题过渡、minigame 键盘与收起档绘制。

- 2026-09-08 资产工作区与整场戏默认宠物：主仓工作区已完成，未提交；70 项定向测试、check/build/feature:validate 通过。触达 MaterialWarehousePanel、VisualAssetLibrary、ShotAssetBindingPanel、shared/visualAssets、visualAsset 持久化/生成/门禁及 storyAgent 生成快照；相关文件已释放。

> **归属怎么判**：author 字段全是 `jane-githu`，区分不出会话。可靠判据只有两条——
> `git reflog` 里这条是 `commit:`（直接在主仓提交）还是 `merge <分支名>:`（从哪个 worktree 合入），
> 加上触达的文件属于哪条线。**不要用「时间重合 + 刚跟谁通过信」归因**：
> 2026-08-23 下午已经连错两次，第二次差点让人去改错的地方。

| 时间 | 提交 | 内容 | 归属（判据） | 触达热区 |
| --- | --- | --- | --- | --- |
| 09-08 | `061893f` / `6694e07` / `482e8eb` | 照片追问已合 main；Story 1196 三图生成五视图 1787–1791 与合板1792，裁切被质检拦截；进度显示与图注顺序修复，宠物全身留边加强但未付费复验。无额外重购 | 聊天照片接手任务收工 | VisualAssetLibrary.tsx、visualAssetCreation.ts、测试及账本 |
| 09-08 | `ba0f1cf` / `3ea80c9` | 聊天照片艺术素材合入本地 main：复用素材库、原位报价确认、宠物补充顶视与回执防重。主仓定向回归 80/80、check/build 通过；main:3000 目标故事已显示聊天入口和示意。已清理对应 worktree/分支，未推送、未付费；三张猫图已收到，导入与真实成图验收待继续，功能保持 observing | **聊天照片艺术素材线**（merge codex/text-to-image-content-art） | `StoryAgentChat.tsx`、`ChatPhotoAssets.tsx`、`visualAssets/**`、`server/routers/visualAssets.ts`、`server/services/visualAsset{Creation,Persistence}.ts`、`shared/visualAssets.ts`、功能账本 |
| 09-05 | `0da6b0a` / `f997cf7` | 字幕与多音轨剪辑 U1–U10 完整落地，并扩展“添加声音”为旁白、音乐、环境声和音效；旁白按字幕 cue 对齐，生成类声音按镜头位置与情绪组织 302 提示词，付费提交前强制服务端报价确认。补齐受管资产、持久任务账本、崩溃恢复、导出混音与旧入口退役门禁。主仓浏览器验证通过；全量 492 文件、4215 用例通过，`pnpm check`、build、migration、feature ledger 与环境门禁均通过 | **字幕与多音轨剪辑线**（最终验收树直接提交 `main`，随后以 `ours` merge 记录原分支 12 条阶段提交） | `EditingNleWorkspace.tsx`、`client/src/features/creationEditor/timelineMedia/**`、`server/routers/timelineMedia.ts`、`server/services/{storyAudioGeneration,storyNarration,timeline*}.ts`、`server/db.ts`、`drizzle/**` |
| 09-04 | `7e10858` | 个人记忆与每日来信 U7：账号级足迹聚合、来源解析与记忆控制 API。tRPC router 的 userId 一律取 ctx.user.id，input schema 不接受任何身份字段；新增失败关闭护栏（routers.ownershipBoundaries.test.ts），只要有 procedure 接受客户端身份字段或不读 ctx.user.id 就直接红，已验证真的会红。时间线用 keyset 分页（occurredAt DESC, id DESC），真实 MySQL 验证同一秒内多条事件靠 id 兜底不被跳过。聚合器不跨业务表 union，只有详情 resolver 才回源理解或来信权威——来信没有写新事件，daily_letter_version 语义留给 U6 决定。来源 resolver 对六种 sourceType 逐条重新验证归属，失败关闭；新增受保护足迹媒体端点 `/api/personal-memory/media/:eventId`，不重定向到不鉴权的 `/api/images`。修了实现中途发现的真实 bug：日期详情曾靠"最近 100 条事件"过滤，活跃用户翻旧日期会静默返回空，已改精确查询并锁两条回归测试。合并前主仓门禁：tsc 干净、452 文件/3956 用例、MySQL 集成 38/38、feature:validate 通过 | **个人记忆与每日来信线**（reflog 为 `merge codex/personal-memory-daily-letter:`） | `server/services/personalMemoryTimeline.ts`、`server/routers/personalMemory.ts`、`server/_core/{index,personalMemoryMediaRoute}.ts`、`server/db.ts`、`shared/personalMemory.ts` |
| 09-04 | `0455994` | 个人记忆与每日来信 U5：可追溯提炼、冲突处理与用户反馈状态机。提炼输入结构校验（question/quotation/hypothesis 结构性清零、project_scoped_instruction 强制 scope=project、行为信号来源强制 origin=inferred，全部服务端硬校验不信模型自报）；理解状态机新增 expectedRevision 序列检查（真实 MySQL 并发测试才抓到只查 state 不够）；归档/恢复/忘记/来源清空重算/手动纠正全部实现，忘记同事务递增隐私 epoch、建立 JSON 抑制记录。Runner 可显式 start/stop、单 tick 不重叠、单用户份额限制、独立 kill switch、SIGTERM/SIGINT 优雅关闭；提炼走算力账本，预占对象是新增的平台系统账户（默认零余额不自动充值），模型供应商 allowlist 默认空。真实 MySQL 上发现并修复第四个死锁（job claim 原子单行更新）；顺带修 U2 遗留 bug（每日留言事件快照曾截断 200 字）。端到端接线测试证明捕获→claim→提炼→完成→理解可见全链路真实打通。回填 apply 仍保持阻断 | **个人记忆与每日来信线**（reflog 为 `merge codex/personal-memory-daily-letter:`） | `server/db.ts`、`server/_core/index.ts`、`server/services/{personalMemoryExtraction,personalMemoryJobRunner,personalMemoryEvents,personalMemoryPersistence}.ts`、`shared/personalMemory.ts` |
| 09-03 | `4ac430d` | 个人记忆与每日来信 U3+U4：七个图片采用入口+文章create_version 映射为可追溯经历，采用语义只能由 router 边界显式传入（禁止从 metadata.source 反推）；文章采用与 stories.body 的 CAS 共享同一事务边界。回填只做 dry-run 四分类，历史图片采用基本判 ambiguous（历史signal 行区分不了用户点击与自动路径），apply 硬阻断等 U5；对账为纯函数只发现不修复。修真实 MySQL 上并发首开来信的间隙锁死锁（改乐观插入+有界重试）。**合并前用真实代码路径冒烟验证**（本地+真实 MySQL），非仅单元测试 | **个人记忆与每日来信线**（reflog 为 `merge codex/personal-memory-daily-letter:`） | `server/db.ts`、`server/services/{personalMemoryAdoption,personalMemoryReconciliation,publishingPersistence,storyBodyPersistence,directorAdvice}.ts`、`server/routers/{creationAgent,publishingDraft,storyAgent}.ts`、`scripts/backfill-personal-memory.ts` |
| 09-03 | `660bba9` | 个人记忆与每日来信 Phase 0 + U1 + U2：九张新表与 `0017` 迁移；跨租户引用由含 `userId` 的复合外键在库层拒绝；每日来信正文收敛为不可变版本这一个写入口，日期级 `emotion_daily_letters` 降级为当前版本指针 + 可重建投影，并加门禁测试禁止绕过；普通聊天与每日留言在服务端成功边界捕获（本地 outbox 与消息同一次 copy-on-write，跨聚合靠带水位的幂等 projector）。**首次在真实 MySQL 上跑通集成测试 26/26**（含 `0017` 在全新 utf8mb4 库上完整 journal 重演），期间修掉两个只有并发才暴露的 REPEATABLE READ 快照读问题。捕获默认全关，runner 未启动、未回填 | **个人记忆与每日来信线**（reflog 为 `merge codex/personal-memory-daily-letter:`） | `server/db.ts`、`drizzle/**`、`shared/promptLineage.ts`、`server/services/{storyConversation,promptLineageStore,emotionDailyLetters}.ts` |
| 09-03 | `3b578c5`（PR #7） | 合并手机跨端聊天与正文、统一账号和算力账本基础、微信原生 mock 壳层、成片版本、抽帧恢复、OpenAI 路由与美术语义；审查后补修历史账号会话归属和对话并发幂等。完整门禁 436 文件、3643 测试通过。测试站只读预检因迁移 ledger 7/17、缺账号表和 `OTP_DIGEST_SECRET` 判定 No-Go，未部署、未迁移、未重启 | **移动端与环境收敛线**（GitHub PR #7 合并；本地功能/staging worktree 与已吸收分支已删除） | `server/db.ts`、`drizzle/**`、`server/_core/oauth.ts`、`server/services/storyConversation.ts`、`client/src/features/mobileWorkspace/**`、`miniprogram/**`、`docs/features/feature-ledger.json` |
| 08-26 00:01 | `5c9d750` | 统一所有视觉层的对象选择、移动、剪辑、抽帧、复制粘贴、删除、会话撤销与普通镜头生成采用；抽帧资产永久留仓，Story/Timeline/Take 聚合写入原子化；同步保留刷新延迟优化。合并前门禁 380 文件、3193 测试全绿 | **统一视觉图层剪辑线**（reflog 为 `merge codex/feat-unified-visual-clip-operations:`） | `EditingNleWorkspace.tsx`、`StoryboardEditRow.tsx`、`StoryAgentContext.tsx`、`creationAgent.ts`、`storyAgent.ts`、`storyMaterials.ts`、`visualClipEditing.ts`、`server/db.ts` |
| 08-23 17:43 | `8d19b94` | 删掉图生图链路里没被用上的代码 | **图生图对话框线**（reflog 为 `commit:`，直接在主仓提交；文件全属图生图链路） | `chatImageRefs.ts`、`useChatImageRemix.ts`、`useAssetSwapProposal.ts` |
| 08-23 17:47 | `f0ce930` / `1f89f5b` | 清掉多轨剪辑重构留下的死代码 | **clip-move 线**（`1f89f5b` 的第二父提交来自 `claude/multitrack-editor-reset`）。该线当日收工，worktree 与分支已按规矩删除 | `visualClipEditing.ts` −27、`visualClipModel.ts`、`creationAgent.ts` −14、`EditingNleWorkspace.tsx`、`StoryboardEditRow.tsx` |
| 08-23 18:07 | `8e85541` | 视觉资产：参考图改走自有 OSS、一致性闸门按小句判定、冲突裁决逐条配对 | **视觉资产标准板线**（08-22 完成未落库，由架构收敛会话代为提交；原作者已核对提交信息属实）。这批是真实付费验出来的，累计 ¥31.29 | `imageGen.ts`、`storyAgent.ts`、`visualAsset*` |
| 08-23 18:12 | `6aed6d2` / `41d1797` | 补齐三份未落库交接文档；新增架构收敛需求文档与用户裁决 | **架构收敛线** | 无（纯文档） |
| 08-23 18:25 | `414331b` | 新增本看板 | **架构收敛线** | 无（纯文档） |
| 08-24 02:30 | `4cd2241` | tsconfig 移除 `**/*.test.ts` exclude 的摸底报告：exclude 系初始提交的模板默认值；移除后 208 个既有错误全在测试文件内，生产代码零错误 | **tsconfig 类型检查线**（reflog 为 `commit:`；只新增 `docs/qa/` 一个文件） | 无（纯文档，未动 `tsconfig.json`） |
| 08-24 02:42 | `8ae55a8` | tsconfig 棘轮：240 个测试文件纳入 `tsc --noEmit`，58 个存量失败文件冻结为基线；补漏写的 `target: ES2022` 并钉住 `useDefineForClassFields: false`（产物逐字节不变）。存量 208 个错误按设计未修 | **tsconfig 类型检查线**（reflog 为 `commit:`；只动 `tsconfig.json` + 新增守卫 + `docs/qa/`） | `tsconfig.json`（全库门禁，新增热区候选） |
| 08-24 02:41 | `86465a1` | 滚动剪辑在隐式位置下不再砍短总片长：`trimTimelineItem`／`splitTimelineItem` 改为必传调用方已解析的真实 `startFrame`，删掉 `buildTimelineLayout([item])` 单元素重建；隐式与显式两种形状各补一条「总结束时间不变」回归测试；顺带把 U2 搬家后账本里三处 `timelineActions` 旧路径修正，`feature:validate` 恢复通过 | **滚动剪辑修复线**（reflog 为 `commit:`；由架构收敛线开卡、用户裁决归本线执行） | `shared/timelineEditing.ts`、`shared/timelineCommands.ts`、`server/routers/storyAgent.ts`（**仅** `splitTimelineItem` 调用点一行） |
| 08-23 18:16 | `9ba6e2d` | 修竞态：素材库未拉回时，「换成素材里的人物」被静默放行给通用改写 | **图生图对话框线**（reflog 为 `commit:`；文件全属该链路） | 无（未动 `server/`） |
| 08-25 | `7325a83`→`91b0b49`（三次 `merge:` + 三次账本证据提交） | 刷新延迟修复，按 Phase A→B→C 落地：A 把 CreationEditorContext 十项 query 的 `isLoading` 拆出 `initialStoryLoading`（新增 `isStoryScopeReady()`/`resolveInitialStoryLoading()` 纯函数），EditingNleWorkspace 的整页 spinner 门改用它；B 给 `storyList`/`storyGet` 两个初始化 query key 各加 5 秒窄 `staleTime`（`recentStoryListCache.ts`），`refreshStoryList` 新增 `allowRecentColdEntryCache`，手动刷新/删除/backToList 都不受影响；C 本地模式读单 Story 提示词投影不再复制整份仓库，新增 `getLocalPromptLineageStateForStory()`/`getLocalPromptCompilationHeadsForStory()`（先筛后 clone）与 `loadStoryPromptCompilationHeads()`，`storyMaterials.getStoryMaterialState` 改用窄函数。主仓 3000 用 Story 1186 连续 3 次整页刷新实测：镜头立即可见、`storyList`/`storyGet(1186)` 各恰好 1 次请求、`getStoryMaterialState` 热调用 45-48ms→9-13ms。证据已写入 `recent-story-entry.history`/`prompt-lineage.history` | **刷新延迟修复线**（reflog 为 `merge:`，从 `.worktrees/story-refresh-latency` / 分支 `claude/story-refresh-latency` 合入；已按 AGENTS.md 收工删除） | `client/src/features/creationEditor/CreationEditorContext.tsx`、`client/src/features/creationEditor/views/EditingNleWorkspace.tsx`、`client/src/features/storyAgent/StoryAgentContext.tsx`、`server/db.ts`、`server/services/promptLineageStore.ts`、`server/services/promptLineage.ts`、`server/services/storyMaterials.ts` |

---

## 热区文件（改动必须先登记）

同一事实目前仍有多个写入者，或多条线同时在改：

| 文件 | 为什么是热区 |
| --- | --- |
| `server/routers/creationAgent.ts` | `updateStoryTimeline` 仍接收整份 items；是架构收敛第一刀的目标 |
| `client/src/features/creationEditor/CreationEditorContext.tsx` | `saveTimelineItems` 22 处引用，整份 timeline 写回的唯一来源 |
| `server/services/visualClipEditing.ts` / `shared/visualClipModel.ts` | 新落地的 `moveVisualClip` 家族，与上面两处争同一个事实 |
| `client/src/features/creationEditor/views/EditingNleWorkspace.tsx` | 底部时间轴，第二个可编辑表面 |
| `client/src/features/creationEditor/views/StoryboardEditRow.tsx` | 上方 Storyboard 图层，第一个可编辑表面 |
| `server/routers/storyAgent.ts` | 视觉资产、图生图、剧本三条线共用 |
| `server/db.ts` | 109 个导出、53 个文件直接引用，任何改动扩散面最大 |

---

## 当前待决（用户已知，未拍板）

- 用户对**两个剪辑界面**（上方 Storyboard 图层 / 底部 Timeline）都不满意，倾向合并成一个。
  合并范围尚未确定，见 `docs/brainstorms/2026-08-23-architecture-convergence-requirements.md`。
- 架构收敛的第一刀已获批：关闭整份 timeline 写入口，位置只走 `moveVisualClip` 家族，
  批量操作（撤销、整层重排）也必须表达成服务端领域命令（用户选了严格方案）。
  **这会改动上表前三个热区文件**，其他会话请避让或先协调。
- `server/routers/storyAgent.ts` 上有两条线会碰面：架构收敛（timeline 写入口）与视觉资产标准板
  （provider 白名单 + 估价分支）。后者尚未动手，动手前会先更新本看板。
- 视觉资产标准板线在等用户两件事：OSS 凭据；是否放开 gpt-image
  （用户一小时前在两个方案里选了另一个，图生图线希望改判——**这是用户的决定，任何会话不得代为翻案**）。

图片参考通道修复（2026-09-08，工作区未提交）已释放文件：单张本地参考入口及报价、供应商错误保真已完成；真实请求302 fetch failed，未出图，未重复提交。代码为StoryboardReviewBoard/storyboardImageRenderPlan/rerender及测试，证据见docs/qa/storyboard-image-confirmation-2026-09-08.md。

2026-09-09 参考图异步适配修复已释放文件（未提交）：imageGen.ts及测试；75项通过、类型/构建/账本通过。未新增付费任务，真实出图和Story回执持久化仍未验收，详见docs/qa/storyboard-image-confirmation-2026-09-08.md。

2026-09-09 统一镜头渲染入口收工：`47c226b` 实现、`ecf3845` 窄列排版，已合入main并保留微信最新更新与原图片修复基线。4408项测试、check/build/feature/migration通过；主仓库3000完成四张总价确认取消、删猫刷新和重新选择验收，无新付费请求。热点storyAgent路由、StoryboardReviewBoard、rerender与资产上下文已释放，独立worktree与分支清理；证据见docs/qa/unified-shot-render-2026-09-09.md。上文图片修复“未提交”记录已随47c226b归档，单张真实成功证据为1793。

2026-09-09 MJ镜头渲染收工：`2ccd7b1` 已合入main，按用户要求切回MJ，1–4张一次约¥0.68、5–8张两次约¥1.36；显式参考直接base64输入，不因公网托管失败切换模型。242项相关测试通过，主仓库3000无付费验收通过。热点文件释放，worktree/分支清理；证据docs/qa/mj-shot-render-2026-09-09.md。

2026-09-09 预览图聊天改版收工：460c2b5已合入main；直接点图→聊天修改→MJ报价→新候选。93项相关测试、类型、构建与功能账本通过；主仓3000猫图1793实际发送到MJ四张¥0.68确认并取消，未付费生成，原图与选图保留。工作树/分支清理，热点释放。证据docs/qa/preview-chat-revision-2026-09-09.md。

2026-09-09 图片字幕层收工：1537bed入口/排版、2ca728d读取投影修复已合main；149项初始回归、102项修复回归、类型/构建/41卡账本通过。main:3000镜头02真实手绘/样式/保存/两次刷新通过，保留原台词示例，未改原图、无付费调用；视频导出自定义图片文字层仍是明确缺口。两次独立worktree及分支已清理，ShotPreview/ImageClipEditorPanel/EditingNleWorkspace/publishingAlbum/storyMaterials及账本热点释放。证据docs/qa/image-subtitle-layer-2026-09-09.md。

2026-10-29 book media local work released (uncommitted): inline image chat, masked edit and inline video entry; media 63 tests and draft-safety 69 tests, typecheck/migration/ledger pass. Browser click/region/video quote and exit/reselect verified, no paid generation or deployment. QA: docs/qa/2026-10-29-book-media-editing.md. ChapterTextModules/ChapterWriting/BookBlockCanvas/BookMediaChat, StoryAgentChat, bookMedia routes, videoJobs and masked-target migration files released.

2026-10-29 scribble selection local changes released, uncommitted: BookMediaChat/segmentation/creationAgent plus tests and QA. UI multiple-stroke drawing verified; real vision timed out once, unknown outcome, no retry. No image modified or deployment. See book-media-editing QA.

2026-10-30 书模块发布窗口：本会话独占main提交与部署，仅发布框选、多块拖放缩放、紧凑双栏和联动缩放。以74960441为基线隔离构建，保留其他会话未提交工作，不含媒体改图/视频/每日信/迁移0038。

2026-10-30 书模块发布收工：fe12de4e已push main并部署，框选/整组变换/紧凑双栏生效；69项独立MySQL、215项小程序、类型/构建/保存回归通过；全量14项既有失败已主干对照。109文件及HTTPS资源校验通过，生产配置/数据库未改。发布窗口释放，其他会话工作保留。证据docs/qa/2026-10-30-book-columns-release.md。

### 2026-10-30 素材收集本地验收追加

本会话：手机聊天收集素材：生成记忆与故事。Web功能已接入唯一主仓3000，小程序17个业务/测试/部署说明文件已无冲突接入主仓；均未提交、未推送、未部署。另一会话的编辑器修改与小程序10份旧计划保留。工作树仍含未提交工作，不能清理。

证据见 `docs/qa/2026-10-30-mobile-material-capture.md`，功能卡 `mobile-material-capture` 为partial。真实文字自动成文、图片理解、原件失败恢复与来源重开通过；豆包ASR权限不足、备用服务不可用，已向用户请求配置；双手机系统分享未实测。请勿将iPhone快捷指令签名、SW协议单测或小程序1608项通过当作手机验收。

2026-10-31 模块转换收工（未提交/未部署）：六点菜单新增图片→文字/音乐、文字→图片/音乐；源模块保留，结果安全插入并沿用保存撤销。32项定向测试、类型、75卡账本通过；真实图片理解、插入和刷新保留已验证。音乐/图片付费供应商未实测。文件释放，QA docs/qa/2026-10-31-book-module-conversion.md。

2026-10-31 自动插入/音乐仓库完成（未提交未部署）：生成结果自动新增正文模块，文字先存仓库，音乐/图片复用现有资产；音乐与文字仓库可再次插入。18项测试、类型通过，音乐列表实测。所涉文件释放。

2026-10-31 合并文字与有声书本地交接：多选右键合并/撤销实测通过；有声书复用朗读报价与入库/自动插入，25项测试+类型通过，但真实302TTS返回HTTP500/submission_unknown，不重试，原文保留，尚未实际生成。文件释放，未部署；QA docs/qa/2026-10-31-merge-audiobook.md。

2026-11-01 书模块发布窗口：本会话独占main提交/push/部署，隔离发布多选/栏宽/章节字号、音乐/仓库/转换、合并换行及429提示；保留其他会话未提交工作，不含改图/视频/手机采集数据库迁移。

2026-11-01 书模块发布收工：c05eba77已push main并部署；109产物文件校验、生产readyz通过，保留旧hash资源及回退备份。模块专项61项/修正回归25项/小程序215项通过，MySQL68项+超时文件重跑10项通过；全量15项既有失败主干复现。发布窗口及文件占用释放，其他会话工作完整保留。详见docs/qa/2026-11-01-book-modules-release.md。

2026-11-02 17:35 微信出码待凭据：HTTPS签名/nonce已通过，SDK invalid access_token；原生e1cfcbd服务端出码适配21专项通过，等待用户从微信后台取得AppSecret后亲自填腾讯云WECHAT_APP_SECRET。相关截图/日志/tmp/wechat-qr-live-20261102，Web前端未切、兼容后端已上线。暂停占用Web生产发布窗口，其他发布必须保留已上线扫码兼容后端；本对话恢复时重新核对线上基线，禁止直接复用旧frontend发布包覆盖其他会话。

2026-11-02 18:05 微信出码恢复独占发布窗口：用户已保存AppSecret，签名请求200且真实PNG/JPEG头通过（78,961字节）。线上兼容后端及前端491ce1bd基线仍匹配，无发布锁。继续网页配置、小程序二维码编译验收和内部develop上传；其他会话暂不切换生产。

2026-11-02 微信真实扫码发布完成并释放生产窗口：原生e1cfcbd服务端出码已部署，用户AppSecret配置后200；生产Web+DevTools真实二维码确认→/editing、拒绝、过期均通过，无故事写入。内部开发版0.1.1102qr上传；Web前端ececbb11已切换，ready/mysql/required与115产物校验通过。重要：保留已上线11文件扫码兼容代码和3项QR配置；其他待发布工作树须重建在此基线上，不能覆盖为旧六位码UI。env_version=develop，普通用户正式版/手机扫码和故事导入UI尚未完成；原生工作树保留e1cfcbd部署来源，待安全收敛。QA docs/qa/2026-11-02-wechat-qr-login.md。

2026-11-02 微信手机扫码六位码反馈续修（本对话）：占用原生web-login确认页/入口生命周期及专项测试，Web扫码发布内容暂不改。检查冷/热启动scene处理；保留签名、本人确认、两分钟和旧协议。手机尚未通过，不把DevTools成功代替真机验收。原生沿用codex/wechat-qr-live-20261102独立树。

2026-11-02 用户确认登录/迁移顺序：本对话继续原生确认页默认扫码与兼容入口、Web迁移提示联通核对；不抢占其他会话发布，不把登录/导入本地验证称为线上完成。

2026-11-02 微信故事迁移发布准备：本对话占用生产发布窗口，基于已上线扫码ececbb11隔离25文件增量；不合并主仓其他修改。新增/v1/web-import已获用户确认并提交，两个云端WEB_STORY_IMPORT_ENABLED已保存。原生93e9907内部0.1.1102qr2上传成功；Web仍旧版，等待隔离类型检查和暂存上传完成后切换。

2026-11-02 微信故事迁移已发布并释放生产发布窗口：wechat-import-20261102隔离25文件、115产物验证、48专项/75草稿/1MySQL/类型通过。签名/v1/web-import路由及两云开关、Web WECHAT_BOOK_IMPORT_ENABLED已开启。真实登录→可选迁移→虚构#115书稿打开通过；回收测试副本待用户浏览器确认。其他发布必须保留本次登录与迁移代码/开关，旧扫码ececbb11已不是当前线上基线。原生93e9907/0.1.1102qr2已上传，真机待验收。

2026-11-02 清理回执：用户明确回复“已清理”，确认处理本次虚构网页测试副本#115的回收提示。浏览器连接未恢复，未独立复核状态；小程序源稿未改。

2026-11-02 微信登录后续排查：用户明确要求小程序同一账号及余额。本会话占用 PublishingDraftWorkspace 新草稿空态及对应测试、TopBar 微信身份展示的定向修复，核查小程序共享账本与 profile 来源；保留其他会话视频/章节改动，不合并账号、不直接修改余额、不触发付费生成。尚未占用生产发布窗口。

2026-11-02 21:38 本对话占用生产发布窗口：以 wechat-import-20261102 为唯一基线，隔离发布新草稿空态、微信称呼同步、用户新确认的两端合计5算力赠送去重；启用已存在的签名共享钱包接口。用户已亲自保存 getOpenId 钱包连接配置。111专项、真实MySQL跨进程赠送去重1项、构建/类型通过；不合并主仓其他修改，不回收任何历史赠送。

2026-11-02 21:49 微信账号续修发布完成，立即释放生产发布窗口（支付宝会话可接手）。最新权威运行源：/tmp/wechat-account-followup-20261102/src；生产manifest=/opt/Drinking-Time/dist.release-wechat-account-followup-20261102.json，release=wechat-account-followup-20261102，115产物校验及ready/mysql/required通过。旧wechat-import/qr基线不得覆盖。必须保留本次TopBar无名微信头像、新故事-1文字入口、server/services/{webLogin,webLoginGift,accountIdentity,computeLedger}.ts、server/repositories/computeLedger.ts、server/_core/shiguangDesktopBridge.ts及此前25项登录/导入源码。新增服务器SHIGUANG_COMPUTE_ENABLED=true，既有QR/导入/桥接配置保持。用户亲自保存getOpenId连接配置，DevTools余额15.00与网页一致；用户重登后岱真实可见。支付宝本地computePayment/payments/alipay改动未覆盖、未包含本次发布。主仓临时账本类型错误已修复，隔离tsc通过。下一会话请基于上述源复制支付宝最小差异并校验当前manifest；不要从主仓整体构建覆盖他人未发布工作。QA docs/qa/2026-11-02-wechat-account-followup.md；本对话只继续文档和导入入口说明，不再占用部署。

2026-11-02 英文界面覆盖续修：本对话按用户要求补齐桌面英文UI，沿用uiLanguage显式词典；占用uiLanguage/messages与桌面导航、聊天、书稿、生成菜单及相关弹窗的界面文案。只翻译UI，不改写用户故事/输入/生成内容，不抢支付宝发布窗口。完成后另行核对最新线上基线。

2026-11-02 23:04 英文界面发布窗口：本对话以支付宝最新 alipay-enable-20261102 源为基线隔离语言文案增量；服务器该manifest与后端7572fce9一致、无发布锁。仅发布前端资源，不重启服务、不改.env/数据库/后端；保留微信与支付宝链路。上线验证完成后释放。主仓其他未发布视频流程仍不包含。

2026-11-02 23:20 英文界面已发布并释放生产窗口。最终权威运行源=/tmp/desktop-ui-english-20261102/src；最终manifest=/opt/Drinking-Time/dist.release-desktop-ui-english-polish-20261102.json。115产物和ready/mysql/required通过；只更新前端JS/index/app-release，后端仍支付宝7572fce979a69b877e226cbbc6935f41d6ae2081f95c3ec2bf111d368ee718af，.env/数据库/进程未改。正式站English导航、书稿、导入提示、账号页已验收，岱/15.00未变。后续发布必须在本源基础保留全部语言词典与已接入UI；旧alipay-enable源不能直接覆盖前端。主仓其他未发布视频工作仍保留，未整体提交/合并。1255隔离回归的源代码断言更新后69项复跑通过，最终文案11项/类型/构建通过，账本77卡通过。详见docs/qa/2026-11-02-desktop-english-ui.md；语言新增法语及旧helper通知仍列缺口，不声称法语全量翻译。

2026-11-02 微信导入章节展示修复：本对话占用 ChapterWriting / ChapterTextModules / BookBlockCanvas 的定向界面改动及对应测试，按现有导入凭据的 heading1/parentId 显示章节序号和收起目录；不重导、不覆盖已编辑的正文/图片/字体，不恢复独立章节工作台。未占用生产发布窗口，其他会话请避免同时修改这些文件。

2026-11-02 微信章节目录修复申请发布窗口：以 desktop-ui-english-polish-20261102 源为基线，隔离六个文件的展示增量；仅替换前端资源，不重启服务，不改数据库/原故事/环境，保留微信账号与英文功能。76项测试和类型/构建通过。本次生产校验后释放窗口。

2026-11-03 微信导入章节目录修复上线并释放发布窗口。当前权威运行源=/tmp/wechat-chapter-presentation-20261102/src；manifest=/opt/Drinking-Time/dist.release-wechat-chapter-view-20261102.json；115产物与ready/mysql/required通过。仅前端，后端/环境/数据库未改；保留微信扫码、迁移与英文界面。新标签正式站对已有真实书稿只读验证11章顺序及第六章展开/收起；原文、图片和字号未写入，展开状态仅当次界面。76项测试、类型、构建及77卡账本通过；保留原书页分页和跨页行为。下一发布以此源为基线，不要覆盖为旧英文源。QA docs/qa/2026-11-02-wechat-chapter-presentation.md。主仓其他未提交修改保留。

2026-11-03 视频按钮转圈排查：本对话占用 StoryboardReviewBoard 视频生成按钮状态、人物一致性预检与对应测试；保持主图/连续性/费用确认及既有任务、账务和去重约束，不提交或重试付费生成。尚未占用生产发布窗口；具体故事与镜头待用户确认。

2026-11-03 视频按钮等待修复本地完成并释放文件：缺主图时按钮显示不可用及选择首帧的具体提示，不再显示等待鼠标；人物一致性预检30秒超时中止当次未提交的视频，迟到结果不触发提交。58项测试、类型和77卡账本通过；本地3000示例镜头01只读复现0.68算力场景，未调用AI、付费提交、刷新或取消任务。用户截图未提供故事/镜头身份，不将示例推断为用户实际请求；未提交、未部署。代码涉及StoryboardReviewBoard/StoryboardMatrix/预检deadline与语言词典；现有生产源与其他未提交修改保留。QA docs/qa/2026-11-03-video-button-wait.md。

2026-11-03 有声书 500 排查：本会话占用 BookModuleConvert 及对应测试、uiLanguage/messages 有声书提示，修正结果未知提示和当前弹窗重复提交；不触发或重试付费生成，不改变原文、账务和其他功能。跨弹窗/设备的持久任务防重与供应商 HTTP 500 根因仍需核实。未占用生产发布窗口。

2026-11-03 有声书 500 续查本地完成并释放文件：BookModuleConvert 对结果未知、等待与网络断开提示核对任务和费用，禁用当前弹窗再次提交，新增中英法文案；34 项测试、类型、77 卡账本通过。未调用付费生成、未部署；跨弹窗/设备持久防重、用户该笔费用及上游500原因尚待核实。详见 docs/qa/2026-11-03-audiobook-500.md。

2026-11-03 会话修复发布准备：本会话核对生产 wechat-chapter-view-20261102 与 main 的差异，隔离准备有声书提示、旧页草稿恢复和视频按钮修复；保留已上线微信/支付宝/语言/章节及其他会话未提交工作。尚未占用生产发布窗口，未触发付费生成。

2026-11-03 会话修复发布准备暂停：已在 /tmp/conversation-fixes-release-20261103/src 以线上 wechat-chapter-view 基线隔离草稿恢复、有声书提示与视频按钮改动，组合68项测试、类型、构建通过；远端现有115项manifest哈希一致、ready/mysql/required、无发布锁。主干 c155d0bc 与线上已发布源码相差至少153个跟踪文件，直接移植出现微信章节类型/接口不匹配；主仓另有247项未提交修改。为避免覆盖线上既有功能及其他会话工作，本次未合并、未push、未部署；临时git worktree及分支已删除，隔离源码保留。下一步须先将线上已发布源码完整、可审计地收敛进main并保护当前工作区，再核验和发布；不得从旧main构建覆盖生产。

2026-11-03 继续发布：按用户要求本会话负责跨分支收敛及生产发布；以线上 wechat-chapter-view 快照为权威基线，隔离核对并纳入此前已部署代码及本次三个修复，保留主仓未提交更改。不启动额外服务，不调用付费生成。其他会话请暂勿同时进行跨分支收敛或生产发布。

2026-11-03 会话修复开始生产发布：线上 wechat-chapter-view 基线已对齐并推送 main 044dd40c；保留主仓259个未提交文件内容并备份。仅前端资源发布，服务器后端、环境、数据库和账号余额不改；发布前重新核验manifest与锁，完成验证后立即释放窗口。组合147项测试、类型、构建和76卡账本通过；本次不触发付费生成。

2026-11-03 会话修复上线完成并释放生产/收敛窗口：main 044dd40c 代码、9f12d94b 验证记录均已push；生产 conversation-fixes-20261103 以前端独立发布，115产物、ready/mysql/required、HTTPS HTML/版本/JS哈希及三项提示文案通过；后端SHA 7572fce9、环境和数据库未改，旧资源保留。主仓259个未提交文件内容在推进main时均校验未变，备份 /tmp/conversation-fixes-release-20261103/workspace-before-merge。隔离源码 /tmp/conversation-fixes-release-20261103/src，实际产物 /tmp/conversation-fixes-release-20261103/published-artifacts，临时git worktree和分支已删除。组合147项测试、类型/构建/账本通过；未触发付费生成。旧页先复制未保存内容再打开新版；有声书供应商500、费用核对及跨窗口防重仍为缺口。QA docs/qa/2026-11-03-conversation-fixes-release.md。

2026-11-03 首页微信码发布：本会话占用 ShiguangLandingPage、WechatEntry、对应样式和临时体验码，保留原手机版/电脑版入口及微信登录导入，二维码原图不变并如实标注11月9日前有效；拟按正式站当前前端基线隔离发布，不改账号/故事/账务。尚未占用发布窗口。

2026-11-03 首页微信码申请合并/发布窗口：以 main 9f12d94b 和生产 conversation-fixes-20261103 为基线，隔离9个文件（含原有功能账本和证据），仅前端发布；保留所有主仓未提交文件，其他会话请避免同时进行跨分支合并/生产发布。4项入口测试、类型、构建和77卡账本通过；体验码未真机验证。

2026-11-03 首页微信码已上线并释放合并/发布窗口：main 2973a9d1（入口）及08590c90（验证记录）均已push，生产 release=wechat-home-qr-20261103，manifest=/opt/Drinking-Time/dist.release-wechat-home-qr-20261103.json。116产物哈希、ready/mysql/required、HTTPS二维码原图哈希通过；正式站浏览器实点确认原设备选择弹窗内手机版、电脑版、微信版二维码与11月9日前有效提示完整可见。仅前端发布，后端/环境/数据库不变，旧资源保留。4项测试、类型、构建、77卡账本通过；未进行手机扫码或体验资格验收。源码与产物保存在/tmp/wechat-home-qr-release-20261103/src，正式截图/tmp/wechat-home-qr-release-20261103/production-entry.png；临时git worktree/分支已删除。主仓原87个未提交文件已保留，备份/tmp/wechat-home-qr-workspace-before-merge-20261103。后续发布以该线上基线为准。QA docs/qa/2026-11-03-wechat-home-qr.md。

2026-11-09 chat 01a1bedb 影片内音乐/字幕子版本完成并释放本轮文件（未提交/push/部署）：shared/server videoMediaVersions、Timeline CAS/音频命令/路由、素材历史保留、快照引用与前端轨道下拉/字典/测试/账本QA。各轨按影片V02→V02.1独立递增，恢复真实切片、新身份防迟到写入、会话/CAS/幂等/撤销保持。14文件155项回归、类型、构建77项草稿保护、89卡及差异检查通过；真实3000故事1217实点音乐V06.2素材14→V08.1素材17、音量修改得到V08.2后恢复V08.1（25%），刷新保留；最终旁白16/音乐17均1934帧、13字幕、影片仍V8，账本155/供应商18/22.96算力未变。旧未保存编辑不可补造、部分作者缺失如实显示，2000项/4MiB上限保留旧记录报错。生产/MySQL未在本轮验收，其他手机号登录修复保留。QA docs/qa/2026-11-09-video-media-versions.md，截图outputs/video-media-versions-20261109/versions.png。

## 待实施：停留帧轻量聊天引用（2026-11-11 用户确认）

功能卡：`paused-frame-chat-reference`（planned）。用户允许择机加入，安排在当前美术提示词与候选确认闭环稳定后实施。本轮只登记需求，没有修改运行代码、故事或生成素材。

体验：暂停预览时在输入区域轻提示“可以直接说：把这一帧…… / You can say: change this frame…”；用户用文字或语音说“这一帧”，消息旁附一个很小的图片标记，点开才展示帧、镜头、时间和版本。无需手动抽帧、找图、上传或增加一排按钮。普通聊天不自动附图。

引用时冻结本次帧身份；随后拖动播放头、切镜头或异步处理不得偷换引用。用户显式点名图片或镜头优先；可复用附件交互更新/取消引用。服务端核验账号、故事、剪辑版本及实际可见源，正确处理裁切、变速、倒放和叠层；不能拿随机采样帧或Take首帧冒充当前画面，也不截取编辑器按钮。独立字幕不误烧成生成素材。空白、缺素材和失败如实说明，不触发付费。

图片与来源版本/时间保存在原镜头仓库和对话，刷新可回看。复用已有读图、美术编译、“修改/保留”、报价、候选与明确采用流程；抽帧不调用生成模型，后续付费调用仍先报价，确认采用前不替换。

复用点：`useFrameReferenceChat.ts`、`chatFrameReferences.ts`、`ChatFrameReferences.tsx`、`timelineFrameExtraction.ts`、`visualClipEditing.resolveShotAtPlayhead`。现有聊天抽帧按指定镜头/时间、默认15/50/85%取源视频；输入虽有playheadMs，resolveReferenceShot尚未使用它，当前不具备自动停留帧引用。

验收：文字/语音同帧；输入后播放头移动仍绑定原帧；明确选图优先；叠层/裁切/倒放/变速定位；切故事/版本不串图；刷新后图标回看；空白失败不购媒体。扩充现有抽帧/聊天测试，并在3001副本验证小图标、预览、取消。真实付费效果另行报价验收。

2026-11-12 对象局部配色续修：占用 framePaletteEdit 及测试、新增局部语义配色执行模块、storyboardImageTask 的本地结果元数据与恢复边界、usePausedFrameChat 文案及相关 QA/功能卡。由 AI 提供对象范围与配色，执行限定区域且锁定亮度；先验证范围外像素/尺寸/实际改色，再在既有 3001 副本对话实测。继承未提交改动保留，冻结文件/3000库/采用视频/音乐/字幕不动，不提交发布。

2026-11-12 对象局部配色本轮收工并释放文件（未提交/发布）：已增加 AI 轮廓＋本地 Lab 执行、有效改色/L/保护区校验、本地结果恢复及未知读图防重复计费；8文件86项和额外8项no-op验证、类型、98卡、diff与冻结哈希通过。3001实测读图请求 db29434b 超时，无新图，operation252费用待核对；缩减轮廓新方案已在3001对话报价最多0.26552算力，尚未确认，等待用户决定下一次付费调用。真实轮廓与配色效果仍未验收；generatedImages/剪辑/视频/音频均与本轮前相同。证据 /tmp/frame-semantic-palette-20261112；继续前查看QA末节，禁止把本轮当成功出图、禁止自动重购未知读图。

2026-11-12 chat 01a1bedb 0.26552算力单次复测结束并释放文档范围（未提交/合并/部署）：3001聊天确认request0d1b5500，读图失败、无新图/蒙版；本次operation253释放预占、结算0，旧operation252仍未知。图片/剪辑/Take/声音/选用记录与前置快照完全一致；不再付费重试，服务和工作树保留。只更新QA/账本/看板，运行代码未改。证据/tmp/frame-semantic-palette-20261112/retry-result.json与retry-page-result.png；具体上游错误诊断未持久化，实际效果仍未验收。
2026-11-12 chat 01a1c440 Next读图续修完成并释放文件（未提交/合并/部署）：framePaletteEdit/任务/聊天/专用env与resolver及测试、QA/账本。144项/类型/98卡/diff通过；3001弹窗批准0.53172后单次Next/Gemini2.5Flash约15秒返回，operation254结算0.16912，结构校验失败、无新图。原响应已丢失，后续已补有界保存与字段错误；未知费CAS冲突不重购保护已修。付费前后图片/剪辑24/Take/声音一致，保留期间并发新增2064。Next专用配置位于git忽略的工作树.env（600），全局占位配置保留；父服务不重启。证据/tmp/frame-palette-provider-20261112。原图效果未通过，不自动重购；训练模型另在继承上下文的新对话01a1cdf8独立推进。

2026-11-12 chat 01a1c440 视频转书本轮结束并释放文件/页面窗口（未提交/合并/部署）：聊天底部重复按钮删除已在3001刷新验收，书页自由输入/可选示例/视频取材与预览代码接通；42相关项、类型、冻结哈希通过。真实1219请求77cec732用21帧和本地转写，Next120秒超时，无文字；operation255费用未知、预占1.56092算力，超过错误展示的授权1.36754，已告知用户。已修复算力换算并阻止未知结果重购，未调整账务。原剪辑修订2/书稿哈希未变，新增同内容来源视频V2；真实预览/采用仍未验收。QA docs/qa/2026-11-12-video-to-book.md。需先核对operation255，禁止自动重购；保留用户指定3001与工作树。

2026-11-12 chat 01a1c440 视频转书可见版本续修完成并释放本轮范围（未提交/合并/部署）：本地0算力原片字幕读取、可校对预览、安全采用载入、作品版本全文与失败状态接通；真实3001故事1219生成21段字幕，校对采用文字V1，刷新后两页书稿与作者/时间/来源V3可读。修复指纹序列化差异避免重复来源导出。52独立测试、类型、账本/diff/冻结哈希通过；剪辑修订2与全部账务记录不变，operation255旧预占仍未知，付费500字改编未完成。QA docs/qa/2026-11-12-video-to-book.md末节，截图text-v1-visible.png。保留用户指定3001与工作树。
2026-11-14 chat 01a1d3cc 分镜修复上线并释放代码/生产窗口：实际回包原媒体引用无text及多个错误父索引；f9742ac6主线2ce3c315，仅后端上线，39项/类型/281哈希/ready/匿名401通过。生成结果仍待确认，真实重生成未验收；未改环境/依赖/账务或用户故事。QA docs/qa/2026-11-14-film-generation-connection.md。
2026-11-14 chat 01a1d3cc 分镜镜头媒体/索引修复上线，释放生产和代码窗口：d8a0ce62/d8eaefa5合main，44项/类型/最新真实回包脱敏回放、281哈希及ready通过；账户真实重生成及界面受浏览器安全限制未验收。QA docs/qa/2026-11-14-film-generation-connection.md。
2026-11-14 chat 01a1d3cc 微信原图转视频修复本地完成，释放生产及代码窗口：f6a2ce67/main a4187b3c，虚构完整导入/隐私/幂等、相关回归、类型和MySQL临时表通过；自动审批阻止上传补丁，正式站未更新，待用户明确授权后继续。QA docs/qa/2026-11-14-wechat-image-video.md。
2026-11-14 chat 01a1d3cc 微信私密图片转视频上线并释放发布窗口：用户明确确认上传，f6a2ce67仅后端，281哈希/ready及线上本人归属、跨账号隔离、文件哈希只读通过；虚构完整导入通过，未写用户故事或重复生成，真实浏览器受限制未验收。QA docs/qa/2026-11-14-wechat-image-video.md。
2026-11-14 chat 01a1d3cc 私密参考图渲染修复本地完成并释放生产窗口：3f30a49e/main db0ded4a，认证/签名/供应商适配模拟和正式站只读签名通过，完整路由6项失败与未改基线相同；新生产补丁被自动审批拒绝，未部署，等待用户确认。QA docs/qa/2026-11-14-wechat-render-reference.md。

2026-11-14 chat 01a1d3cc 私密参考图渲染修复已获用户明确批准并上线：3f30a49e、281哈希/ready及线上签名读取/无签名拒绝通过，未重发付费任务；供应商取图及浏览器实测待验收。QA docs/qa/2026-11-14-wechat-render-reference.md。

2026-11-15 chat 01a1d3cc 正式站渲染回执修复完成并释放范围：2883c8dd已部署，113项/类型与281产物及公网ready/鉴权通过；用户授权仅一次真实MJ，四候选入仓并公网200，原采用保留。历史无回执任务仍unknown，未重复购买，浏览器实点工具不可用。QA docs/qa/2026-11-15-render-receipt-recovery.md。未改其他会话热点或新开dev服务。

2026-11-15 chat 01a1d3cc 三项线上续修占用：confirmedStoryboardImagePrompt、shared/artSystem、ShotImageRenderControl/useShotImageRender 与专项测试；timelineSubtitleEditing/directBookStoryboard 的显式屏幕文字与测试。保留 story-visual-assets 的完整参考选择/候选不自动采用、timeline-subtitle-audio-editing 的人工字幕与空轨权威和30fps；不重发unknown任务。采用 /tmp 隔离源码修改，不覆盖其他会话热点/不启额外服务；尚未占用生产窗口。

2026-11-15 chat 01a1d3cc 占用正式站发布窗口：09184dee，基于线上2883c8dd隔离本次画风/连续性/屏幕文字修复，213项/类型/构建通过。只发布4个编译产物，保留其他会话未发布修改及线上旧资源，随后对用户已授权故事补全原风格与遗漏字幕并至多一次MJ验收；无回执unknown任务不动。

2026-11-15 chat 01a1d3cc 三项续修阶段完成并释放生产/代码窗口：09184dee/f24246d8已push并上线，282哈希/ready/mysql/鉴权/新前端通过，215相关测试/类型/构建/102卡通过。原片补回3处屏幕文字，原13字幕和剪辑、原图采用保留；首个确定画面继承和聊天说明已上线。两轮各一次MJ、共8候选未自动采用，实际仍有书页/文字样版式，画风质量未通过，不再购买；等待用户选择独立全片画风参考或仅文字规则。不能将本轮声称为全部问题修好。QA docs/qa/2026-11-15-film-style-continuity-captions.md；保留其他会话未提交修改，未新增dev服务。

2026-11-15 chat 01a1d3cc 独立全片画风本轮完成并释放代码/生产窗口：04aad47b/bddb3582已push及上线，283哈希/ready/鉴权/新前端通过；独立sref、免费聊天更换/停用和已显示版本校验通过，说明已保存到故事对话。两笔MJ各一次、共8候选未采用，原书稿/字幕/剪辑/采用及旧unknown保持；第二笔隔离旁白制作说明后伪字改善，但细边框/签名及时代忠实度仍待改进，功能partial。不再追加付费，临时导出模块删除，回执备份保留。QA docs/qa/2026-11-15-film-style-reference.md。权威隔离源/tmp/dt-film-style-reference-20261115/src，manifest=dist.release-film-style-frame-20261115.json。其他会话未提交改动保留，无新增dev服务。

2026-11-15 chat 01a1d3cc 生成编辑面板：用户要求编辑报价描述、内嵌图片缩略标签/悬停信息、同屏仓库点击插入。占用useShotImageRender及测试、新ImageGenerationComposer/InlineImagePrompt与共享序列化、shotImageRender schema、confirmedStoryboardImagePrompt/storyAgent正式出图局部、filmStyleReference和对应测试/文案。保留既有费用确认、本人素材校验、单镜最多4内容参考、独立全片画风、候选不自动采用和unknown不重购。隔离源码修改，不改他会话StoryAgentChat/StoryboardReviewBoard/仓库热点；验证不购买模型。尚未占发布窗口。

2026-11-15 chat 01a1d3cc 生成编辑面板占用发布窗口：10个范围内源文件已同步主仓，保留其他会话全部未提交修改；142回归+4正式路由、类型/构建、真实编辑组件/hook无付费浏览器验收通过。基线线上bddb3582及283哈希确认，准备仅发布本次编译变化；不购买模型、不修改用户故事或采用。QA docs/qa/2026-11-15-image-generation-composer.md。

2026-11-15 chat 01a1d3cc 生成编辑面板完成并释放代码/发布窗口：ed81283e已main/push/上线；可编辑描述、缩略图标签/悬停详情、仓库光标插入、删除取消本次引用及独立画风保留。142回归+4路由、类型/构建/102卡、真实组件和hook浏览器验收通过；5更新产物/285哈希、公网ready/mysql/required/新版前端/匿名401通过。无模型购买、无故事或采用写入；正式账号完整付费出图本轮未重测。QA docs/qa/2026-11-15-image-generation-composer.md；源/tmp/dt-image-compose-20261115/src。其他会话未提交改动保留，无新dev服务。

2026-11-15 chat 01a1d3cc 图片400/文字聊天修复完成并释放代码/发布窗口：6784f11e已main/push/上线，4增量编译产物/286哈希及公网ready/mysql/required/新版前端/匿名401通过。真实虚构参考一次MJ4图及下载、正式chat路由自然中文回复通过；211初始回归、最终123服务回归、类型/构建/102卡与真实hook失败UI通过。纯文字启用现有302服务凭据+DeepSeek，主Next401/附图聊天及JSON格式探测限制保留；旧未知预占不动，未写用户作品/采用。临时生产模块和浏览器已清理。权威源码/tmp/dt-render-chat-failure-20261115/src，manifest=dist.release-render-chat-failure-20261115.json，QA docs/qa/2026-11-15-render-chat-failure.md。其他会话修改及主仓3000保留。

2026-11-15 chat 01a1bedb 仓库多选发布：用户已授权合main、push、部署。以fc8cb7d3/线上render-chat-failure隔离仓库、多选与必要源帧引用依赖；其余美术修改保留本地，未付费生成。不改环境/数据库/冻结文件；验证见docs/qa/2026-11-15-warehouse-release.md，发布完成后释放窗口。

2026-11-15 chat 01a1bedb 仓库多选发布完成，释放代码/main合并/生产窗口：2026-11-15 main 9c2bc032 已推送并部署 warehouse-sequence-20261115；仅5个增量编译产物、288文件哈希及公网ready/mysql/required/匿名401通过，HTTP301正确跳转HTTPS。正式站实点第04镜按23→22多选，顺序和非方图保护正确；取消后原页面恢复。无付费生成或采用，连续视频真实供应商成片仍待验收。发布QA见 docs/qa/2026-11-15-warehouse-release.md。未验收美术改动保留，未新增dev服务或工作树；后续生产基线以本次manifest为准。

2026-11-15 chat 01a1bedb: main/deployment window reserved for release-gap repair (Storyboard gestures, chat acknowledgement, clause routing, release-scope audit). Pending region editing remains local and is enumerated in docs/qa/2026-11-15-release-gap-audit.md.

2026-11-15 chat 01a1bedb 发布完成，释放代码/main合并/生产窗口：2026-11-15 补发0c40a9d3已main/push/上线，release=storyboard-gestures-20261115。仅3前端资源，289产物哈希及公网ready/mysql/required/HTTPS301/匿名401通过；后端、依赖、环境和数据库不改。正式站新版缩放step0.1、双指提示、缩放及原生横滑0→279.5→0通过，纵向0/剪辑修订2不变，已恢复原简化显示并关闭临时tab。物理Mac捏合无法由工具模拟，保留人工手感验证限制。未付费/生成/采用。剩余区域编辑与显示联动仍明确暂缓，见release-gap-audit QA。

2026-11-19 chat 01a1e2ff 审片保存并自动进入下一镜完成。主仓3000实读04镜采用#1645全长12秒、剪辑46，05镜提问与先出一版可见。临时故事实点草稿、实帧和原修订恢复后清理。58项定向测试、类型和103卡通过，未提交或部署。

2026-11-18 chat 01a1e2ff 聊天附件与保存回执的原尺寸预览已在 3000 验收，释放本项登记。故事 1217 右侧聊天可查看原尺寸保存图；#2165 的 1:1 实测为 1024×1024，更新候选图 #2166 为暖杏雾蓝、咖啡杯配中文。类型、构建、77 项草稿测试及 103 张功能卡通过。专项 68/69，另两份 Context 冻结基线分别超 9/45 行，未放宽门禁。片尾 50–68 秒暖杏雾蓝方形候选 Take #1640，当前实际采用 #1627；六色对照 #2163。本轮未提交或部署。

2026-11-18 chat 01a1e2ff · 主仓3000原聊天已实测第04镜从3秒逐字输入10秒，保留掠过树梢、对准小屋、穿门入屋三段。展开可逐秒编辑，刷新和免费报价1.76算力已核对。修订41，未提交渲染。本轮文件已释放。

2026-11-18 chat 01a1e2ff · 第04镜在主仓3000原聊天以仓库 #2122 接第03镜，#2132、#2136 作文字参照。三秒逐秒稿刷新可回看，已实测免费报价 0.82 算力及确认按钮，旧草稿独立恢复。未提交付费任务，剪辑修订41。仅本地整合。

2026-11-18 chat 01a1e2ff：第03镜V1已原位采用 #1621，修订40；第04镜已在原故事创建，修订41，聊天保存两图、三秒入屋方案。视频生成读取同期文字和配乐。本地修改记录见 docs/qa/2026-11-18-cut-to-next-shot.md。旧热点行数门禁保留，未发布。

2026-11-18 chat 01a1e2ff：主3000第03镜发送键起飞修正已入仓 V12 / Take 1621，0 算力。聊天可锁定首帧变形主体、回看候选并反馈，旧方案可重开。森林续段已存为待确认草稿。剪辑仍采用 #1617。仅本地逐文件整合，QA docs/qa/2026-11-18-send-button-origin.md。

2026-11-18 chat 01a1e2ff：主3000已核对视频逐秒确认、免费查看报价和原片自动截首帧去鼠标。03镜原Take 1610第0秒 → #2135，发送键像素一致；16秒稿已存，9.48算力待确认，未购买/采用/提交/部署。视频生成请求共用源画面元素限制。QA docs/qa/2026-11-18-chat-video-cues.md。

2026-11-17 chat 01a1e2ff 空格播放恢复完成，释放本轮范围（未commit/push/部署）：普通按钮Space播放/暂停、Enter激活；保留重命名及弹出控件边界。193专项/类型/build含77草稿项通过；主3000普通按钮/时间线实际播放暂停、输入空格、重命名取消、排列弹出及刷新通过。剪辑38/111图/10视频/采用与旧修订逐对象保留，故事正文只推进一次自动保存元数据。QA docs/qa/2026-11-17-space-playback.md；四个代码/测试文件逐一备份比对，冻结/付费/协作/钱包未动。

2026-11-17 chat 01a1e2ff 改图一次确认生成本地完成并释放范围（未commit/push/部署）：10源码/测试逐文件同步主3000，原表单显示张数/总价，明确点击后保存、核对完整请求并接批次生成，刷新不带授权。163项、类型/build77与原页张数/报价/字段刷新保留通过；107图/剪辑36/采用/账务不变，无新付费或新图。#2127擦除质量未验收，聊天刷新滚动仍停较早位置、本轮手动定位；QA docs/qa/2026-11-17-image-confirm-generate.md。

2026-11-17 chat 01a1e2ff 对象删除识别修补完成并释放范围（无commit/push/部署）：14源码/测试逐文件同步主3000；删除一个/保留另一个及尾巴要求进入既有确认卡，旧类别范围不代替实例选择；确认后读取早于保存时限次免费重读。176项/类型/build77及原聊天反馈、2.86待确认报价/刷新通过。107图/剪辑36/采用/全部账务保留，无生成；真实擦除质量、算力补账及整片闭环仍待完成。QA docs/qa/2026-11-17-region-correction.md。

2026-11-17 chat 01a1e2ff 飞机尺寸反馈修补完成并释放范围（未commit/push/部署）：inlineChatDraft.ts及测试补“大一点/调大/缩小”到现有报价并保留否定/比较；50专项、类型、标准build含77草稿安全项通过。主3000原话2123草稿刷新保留并重送，出现2.86算力待确认，未购买。图片103/视频/音频/剪辑36/三账务表与开工基线相同；普通文字401/500及operation249未知未重试/改账。QA docs/qa/2026-11-17-plane-feedback-route.md；冻结、钱包、小程序和其他未提交修改保留。

2026-11-17 本会话两图同批次修补完成，释放本轮源码范围（未commit/push/部署）：计划卡同屏双图状态、仅剩余统一报价、复用2122；GPT原图修改复用现有持久任务和回执恢复，双击/刷新不重购。主3000真实已完成1/2、2092剩余2.86算力、刷新与原剪辑36/历史入口通过。163专项相关项、类型/build含77草稿、103卡/scope通过。100图10视频14音频/采用1608、1609、1617保持，未购买/采用；严格飞机像素保护与真实双图结果/实扣仍待新授权验收。QA docs/qa/2026-11-17-image-edit-batch.md。

2026-11-17 chat 01a1e2ff 双图提交续修完成并释放代码范围（未提交/部署）：确认计划完整快照追加保留，逐图/张数复用既有报价；原3000实际确认、主库submitted、刷新后双按钮与5.72总估价保留，2119单张2.86待费用确认。52相关项、类型、标准构建77草稿及scope通过；99图/10视频/14音频/采用/剪辑36/账务保持。旧消息去重及shotKey省略有记录；没有付费生成或采用，严格飞机像素保护未宣称。QA docs/qa/2026-11-17-image-edit-plan-submit.md。

2026-11-17 chat 01a1e2ff 本机算力口径完成并释放本轮范围（未提交/部署）：已记账27.21明确标注用量记录不完整，24专项/类型和原3000热更新通过；99图/10视频/14音频、故事/剪辑/账务哈希保持。2117–2120报价合计11.44没有结算回执，不追扣、不冒称实际总额或计费已修好。最新改图仅保存确认文字，未接逐张报价/生成；结构化卡片仍draft，按用户要求停在保存不一致。未整页刷新、未重购，候选卡片换行差异继续保留。QA docs/qa/2026-11-17-compute-coverage.md。

2026-11-17 chat 01a1e2ff 多图要求确认本轮停止并释放文件（未提交/部署）：原聊天逐图用途/张数/保留项、分别修改识别、免费参考截图2121已落地；36专项、类型、同步代码标准build通过。实际确认反馈已保存，但卡片同ID状态在主库仍为初稿，保存/刷新验收未通过，按用户要求不改共享冲突合并。双图执行与飞机像素保护未实现；文字误路由247提交未知未重试。候选ChatImageEditPlanCard换行微调未同步。详见docs/qa/2026-11-17-image-edit-confirmation.md。

2026-11-17 本会话Logo双状态与两条失败消息修补本地完成并释放（无提交/部署；后续现场2119完成回执已刷新恢复，97图/V50，未重复生成；用户随后剪辑36保持）：9项前端源码/测试及账本QA逐文件同步；40专项、类型、标准构建含77草稿、103卡与范围检查通过。3000短/长输入、刷新草稿、2118→2117双图原话重发一次2.86报价实测，未确认生成/采用；96图、剪辑35、计费三表保持。旧文字模型401/500与旧失败消息选图刷新恢复边界仍保留，QA docs/qa/2026-11-17-chat-status-retry.md。

2026-11-16 chat 01a1e2ff Launch Video续修本地完成并释放本轮范围（未提交/部署）：视频review条件报价桥接、仓库自动跟随且由早到晚、聊天最新定位/刷新目标恢复、原15基线失败修复已精确同步。全量8180通过/76跳过，最后58专项及类型/build含77草稿项通过；3000真实55项顺序/导航/最新对话/草稿保留通过。2116仍不认可，未付费或采用；26.27–68秒缺画面、新视频/整片分享及协作隔离仍未完成。QA docs/qa/2026-11-16-launch-repair-continuation.md；唯一3000保留，冻结文件未改。

2026-11-16 chat 01a1e2ff 配色反馈与图库移入仓库本地完成并释放范围（未提交/部署）：2116用户反馈仍需调整，原聊天R3记录不满意并追问方向；本镜47图移入既有仓库，聊天保留历史/候选对比/反馈及直达入口。72反馈+22图库专项、类型/build含77草稿安全通过；3000真实第03镜打开/点2116回聊天通过，剪辑28/94图/10视频/27.21保持。QA docs/qa/2026-11-16-launch-repair-continuation.md；不生成/付费/采用，冻结服务未动，整片与协作版本隔离未宣称完成。

2026-11-16 chat 01a1e2ff 产品聊天展示/反馈续修完成并释放代码范围（未commit/部署）：ChatRegionImageViewer大图/黑白mask留在产品内，原卡具体候选反馈提示；回到聊天绑定图片并聚焦原输入框，保留草稿，不填稿/发送/采用。68专项、类型、build含77草稿安全、103卡/diff通过，3000真实2116大图→聊天输入验证。用户要求以后作品展示与反馈均走产品聊天；#2116仍待该聊天内真实反馈，当前剪辑28/94图/10视频/14音频保持。QA沿用launch-repair-continuation；新备份outputs/candidate-overlay.tar.gz与HANDOFF.md。

2026-11-16 chat 01a1e2ff 本轮修补与本地验收完成，释放代码范围（未commit/push/部署）：交接32文件精确同步，账号提交提示、发布审计及测试修补；导出原页面查看/下载回执和空画面诊断；范围原话/保护对象/取消续开、来源标识及放大蒙版；独立少蓝阴影配方与PNG色彩保留。用户已确认树冠范围，原3000免费生成2109→2116，960×960/范围外与保护区0，未采用，等待配色认可。剪辑28、10视频/14音频、94图、27.21保持。90范围TS、39导出TS（16重叠）、20Python、类型/构建含77草稿项通过；全量8113通过/15旧基线失败。诊断导出68秒中26.27秒后缺画面，整片/分享/协作版本隔离未完成；8工作树发布差异待决定。主仓唯一3000保留；QA docs/qa/2026-11-16-launch-repair-continuation.md；最新备份与交接 Documents/Codex/2026-11-16/users-yuandai-documents-new-project-drinking/outputs/HANDOFF.md。

2026-11-16 chat 01a1e2ff 当前编辑修补收尾，释放本轮文件占用（未commit/push/部署）：聊天旧回执按时间插入、重开同镜仓库重置横滑；误删两镜已恢复，V2同层多选/明确确认及持久历史恢复已入主仓3000。最终103专项/类型/构建含77草稿安全项、scope审计通过；原页面取消删除不写入、刷新后历史确认恢复为修订34，Take1608/1609/1617、三镜五引用、聊天草稿和音字幕保留。第一轮验收误触V2删除32后恢复33及快捷撤销失败均在QA保留；最终纯视觉删除走窄写并通过自动保存后撤销回归。整镜快捷撤销冲突保护保留，用持久恢复入口；历史30状态限制保留。仅主仓3000，未触碰冻结文件/协作/钱包/小程序账户，无付费。QA docs/qa/2026-11-16-launch-repair-continuation.md；两份原交接保留，先Launch第5节后第6节，再推进协作版本隔离。

2026-11-16 本会话 V2 单选删除已完成并释放文件范围（未commit/push/部署）：StoryboardEditRow与VisualLayerRow分离预览/编辑对象、跨镜旧帧去重，单选按钮/右键/Delete共用V2确认。82专项、类型、标准构建含77草稿项、scope通过；3000刷新后图片身份、三入口取消、V2五项多选和草稿实测通过。未确认删除作品；修订34、Take1608/1609/1617、94图/10视频/14音频不变。QA docs/qa/2026-11-16-v2-single-selection.md。协作/付费/钱包/小程序未推进，冻结文件未改。

2026-11-16 本会话 #2064 删除残影修复完成，释放本轮文件（未commit/push/部署）：仅VisualLayerRow和两个测试修正显式空clip列表被仓库抽帧回退填回；接手时用户已删到修订35，本轮无重复删除。64专项、类型/build含77草稿项、scope通过；3000刷新#2064消失，四引用/三镜/Take1608、1609、1617/94图/10视频/14音频与草稿保持。QA docs/qa/2026-11-16-deleted-frame-projection.md；仓库原图和恢复保留，冻结文件未动。

2026-11-16 本会话仓库最新在左纠正完成并释放本轮范围（未commit/push/部署）：3产品/3测试文件修复误改升序及最近通知。38专项、类型/build含77草稿项通过；主仓3000实测03组2116/V47最左、全图2116、视频1617，重开/刷新及全部createdAt顺序通过。剪辑35/采用/94图/10视频/14音频及草稿不变。QA docs/qa/2026-11-16-warehouse-newest-correction.md；历史成果保留，无付费或采用。

2026-11-16 本会话框内图片与聊天输入修补完成，释放本轮文件（未commit/push/部署）：仓库常开、框内多图、hover原图、输入自然增高与28px头像；图片与文字顺序进入实际多模态参数，旧报价不复活，报价按钮在最新消息内。3000双图插入/删除撤销/刷新、2110完整原话两次本地报价及取消通过；最终原要求和2110留在草稿，无付费生成/采用。剪辑35/三条采用/94图10视频14音频逐对象保留，仅新增5条验收消息。类型/build含77草稿项与scope通过，QA docs/qa/2026-11-16-inline-chat-images.md。真实付费质量、结果刷新采用及独立的刷新初始滚动位置仍有验收边界。两份原交接保留，先Launch第5/6节再协作；冻结、钱包、小程序未动。

2026-11-17 本会话新图续改与紧凑聊天完成，释放本轮文件（未commit/push/部署）：2117精确恢复来源进03仓库V48首项，续改默认新图/刷新保留；旧视频列表移除、Logo64px下移、上下文字单行、顶部三图标。57专项/类型/build含77草稿项通过；3000原话2117报价与取消、刷新草稿/历史恢复入口实测。95图10视频14音频/修订35/采用/账务逐对象不变，无付费；实扣无供应商回执。QA docs/qa/2026-11-17-chat-remix-followup.md。

2026-11-17 chat 01a1e2ff 本轮中断恢复补丁完成并释放代码范围（未commit/push/部署）：8源码/测试精确同步主3000，85专项、类型、标准build含77草稿项通过；原聊天2126/原话/2.86报价与刷新恢复、仓库常开通过，104图/剪辑36/采用/账务保持，无新付费。文字备用配置未启用、真实通道未验收，Next401/Claude500及250未知费用仍待处理，不称完全修复。QA docs/qa/2026-11-17-chat-interruption.md；冻结/钱包/小程序/协作未动。

2026-11-17 chat 01a1e2ff 单图回传中断修补完成并释放本轮范围（无commit/push/部署）：10源码/测试逐文件同步主3000，167相关/类型/build77通过。截图原任务a0da已成功，免费取回为2127，聊天/仓库刷新保留；既有免费亮度衍生2128/2129，107图/剪辑36/旧采用/账务保持。新请求受理即持久、响应体超时受限、断线只查原任务；无新付费。算力统计仍未恢复，真实cost回执已按输出哈希找到但未补账。QA docs/qa/2026-11-17-accepted-image-recovery.md。

2026-11-18 chat 01a1e2ff 第04镜聊天改图流程已在主仓3000验收，释放本轮文件。原聊天用 #2138 和 #2143 切换精修1张2.86算力、分镜MJ共4张1.36算力，切回再刷新，逐项读回8个创作字段。剪辑41、121图、15条视频、采用与账务一致。模拟通道收到了相同文字与图片顺序；未付费渲染。190项通过189项，架构行数门禁仍报既有的+9/+45；类型检查、103张功能卡、构建及77项草稿保护测试通过。无提交、推送或部署。

2026-11-19 chat 01a1e2ff 分镜物体朝向与局部画风完成并释放本轮文件。主仓3000聊天新增第04镜候选 #2169，刷新后可开792×792原图、点击04定位反馈。复用素材，未新增算力账项，剪辑仍为45。两种改图通道、视频连续性和参考读图相关133项模拟测试通过。真实模型出图质量待确认。

2026-11-18 chat 01a159aa 输入工具离线修复完成并释放范围：StoryAgentChat 工具列移入 ChatComposerTools，回复中附件/听写可准备草稿，停止录音不受回复/导入锁住。3项先失败后通过，127项/类型/103卡通过。原网页访问受限未重试，现场状态、文件窗口/预览/移除、遮挡与网页合成音源仍待获准环境验收；不是完整页面验收。无采音/实际转写/付费/业务写入/commit/push/部署。QA docs/qa/2026-11-18-chat-composer-controls.md；逐文件增量补丁 Documents/Codex/2026-11-18/new-chat-2/chat-controls-diff。保留其他会话未提交改动。

2026-11-19 聊天听写中途断线修复。模拟零结果和部分识别后断线，实测本机录音持续超过十秒、转写回填、重开原故事可见。105 项定向回归通过，未部署。详见 docs/qa/2026-11-18-chat-composer-controls.md。

2026-11-19 聊天附件和麦克风检查完成，释放语音输入相关范围。4317 实测附件选择、预览、移除、语音启动取消及超时恢复。57 项回归与类型检查通过。内置浏览器真实听写仍受启动超时影响；详见 docs/qa/2026-11-18-chat-composer-controls.md。仅本地修复。

2026-11-19 V2 抽帧缩略图鼠标误选已在主仓修复，释放 StoryboardVisualLayerRow.tsx、StoryboardEditRow.test.tsx 和对应功能卡。4317 转发主仓 3000；Launch Video 的 #2099 中心由误选 #2098 变为命中 #2099，取消确认后剪辑仍为修订 45。虚构故事 #1202 实测右键删除 #1892、刷新、仓库保留、恢复修订 3，恢复后剪辑内容与测试前一致（新修订 5）。148 项回归及类型检查通过。未提交或部署。

2026-12-07 书稿右侧聊天接入找旧照、原照局部修复与跨镜分工报价。复用既有候选及确认流程，核对主仓 3000，交接仅含通用增量。

2026-12-07 本轮书稿照片聊天已完成并释放文件范围。3000 实测从旧稿检索、点图进草稿到上色报价，跨镜色调与画风分别引用并追加画风说明；独立验收作品实测免费去亮点、刷新回执及双图框选后返回候选。冻结功能 693e7960，依赖基线 0233e8ea。60 项专项、类型、功能卡和生产构建通过。交接位于 new-chat-2/outputs/book-chat-1207；未部署、未新增付费生成。现有跨工作树发布审计遇到裸 Git 公共目录，需由发布台复核。

2026-12-27 全系统默认连贯旁白与字幕对齐管线完成（分支 `feat/video-edit-gen-20261225`，未 commit/push/部署，零付费调用，零新增前端按钮，热点文件未动）：① `storyVoice302.ts` 火山直连默认优先 `seed-tts-2.0`（回退 `1.0`），确保全片音色统一；② 新增 `server/services/narrationMastering.ts`（FFmpeg `highpass=f=75` + 两遍 `loudnorm=I=-16:TP=-1.5:LRA=7`，保留 1.0x 原速），接入 `storyNarration.ts` 与 `bookVideoAudio.ts`；③ 升级 `scripts/align-book-narration.py`（10ms RMS 静音分窗 + 中文强制 `language="zh"` 的 teacher-forced `find_alignment`，免疫同音字/繁简体差异）并新增 `server/services/narrationAlignment.ts`（自动回退 FFmpeg 静音/比例对齐）；④ 新增纯函数 `shared/continuousNarrationPlan.ts`（静音切分、跨切点 L-cut 连贯流、J-cut 提前入点、避开视频切点 ±6 帧、尾屏防黑屏压缩、2f/3f 微淡入淡出、`speechBindingId` 精确绑定）；⑤ `adoptNarrationCandidate` 与 `placeShotSound` 默认 2f/3f 淡入淡出；`bookVideoAudio.ts` 升级为 `v2` 原速连贯母带版；⑥ 新增 `server/services/wholeFilmNarration.ts` + tRPC `quoteWholeFilmNarration` / `generateWholeFilmNarration`（单次合成→母带→对齐→一次原子 CAS 替换旁白轨与 C1，保留 `screen-text` 与素材库旧资产，支持一键撤销），并接入多镜改台词流程（`useDialogueHookPipeline.tsx` ≥2 镜自动走全片单次母带）与聊天入口（`shared/soundChat.ts` + `EditingStudioPage.tsx`）。验证：`py_compile`、`pnpm check` 0 错、15 组定向 Vitest 147/147 通过、`architecture-boundaries.test.ts` 25/26 通过（仅既有无关 `CollaborationReviewDialog.tsx`）、`/healthz` ok。
