# 图片镜头强绑定 + 跨关键帧场景定位与首尾帧体检 · 交接与开发任务书

- **日期**：2026-12-31
- **适用作品实测样本**：《满城》（`storyId: 1226`，`userId: 48`）
- **交付对象**：新接手的独立开发 Agent
- **目标**：一次性打通两件耦合的“定位”问题——
  1. **图片 ↔ 镜头定位**：图片严格绑定到自身的权威 `stableShotId`，随镜头增删、插镜、改序动态更新归属与 `第X镜 · 第Y秒` 标注，不再窜到第 1 镜或停留在旧镜号。
  2. **跨关键帧场景定位 + 首尾帧体检**：避免 Take #1797 这类“改图前后当首尾帧”导致整场变形，并修复“从图二到图一”顺序未交换的问题。

---

## 一、两个实测现场证据（均来自《满城》本地真实数据）

### 现场 1：Take #1797 渲染时整个场景发生变形
- **相关记录**：
  - `videoTakes.id = 1797`，`model = viduq2-turbo`，`submitPath = /ws/api/v3/vidu/start-end-to-video-q2-turbo`
  - `stableShotId = manual-sh02-mybgys49-idpy62`（当前第 2 镜，原 `片头空白镜头`，`shotSceneDirections` 为空）
  - 图 1 `#2831`（`1798718456858-eef06954-2265-463d-b924-5d27efe2c92e.png`）：城门前为空旷碎石地，**没有任何防御工事**。
  - 图 2 `#2832`（`1798718887179-a1794383-94fa-4230-9a92-35b8095106c9.png`）：在图 1 基础上要求“地面加防御工事、场景再广一点”，于是**同一片地面**长出 7 组木拒马、坑洞与木板，而城墙、山脉、云层几乎未变。
- **双重根因**：
  1. **输入冲突（主因）**：`#2831` 与 `#2832` 是**“改图前后”**，不是同一刚性 3D 场景的两个机位。即便提交 prompt 已带上 `同一3D实景与统一天空定位`（见 `server/services/videoPromptEngineering.ts:15`），视频模型在 2 秒内仍只能靠整片地面变形/溶图把拒马“变”出来。
  2. **顺序反转（硬 Bug）**：用户输入了 `从图二到图一相机跟踪战士骑马`，系统仍按附件顺序提交 `start = #2831 -> end = #2832`，且未清洗 `从图二到图一` 槽位指代词。

### 现场 2：素材库「第 01 镜 · 新增镜头 · 5」窜入其他镜头图片
- **时间线实况**（`timeline-1226-48.json` 前 5 项）：
  1. `manual-sh02-mybk6zkt-ozuqh6`：`shotNo = 1`，`start = 0, dur = 90`（`0..90`），`visualLayer = 1`，`referencedImageId = 2831`（新插入的第 01 镜）
  2. `manual-sh02-mybgys49-idpy62`：`shotNo = 2`，`start = 0, dur = 28`（`0..28`），`visualLayer = 0`（原片头空白镜头，持有 `#2831` / `#2832`）
  3. `manual-sh02-my5qepkz-zdvt5s`：`shotNo = 3`，`start = 28, dur = 45`（`28..73`），`visualLayer = 1`
  4. `book-shot-21-bc92ec5b-eb17-4099-9ffc-4322bae0a6c1`：`shotNo = 4`，`start = 84, dur = 181`（`84..265`），`visualLayer = 0`，`referencedImageId = 2434`
- **现象**：用户选中新插入的第 01 镜时，素材库 `第 01 镜 · 新增镜头 · 5` 后两张图（城墙仰望守军图、骑马进城门图）明显属于后面镜头，却全部显示为 **`第1镜 · 第0秒`**，没有跟随各自镜头编号与时间位置动态变化。
- **直接数据库证据**：`generatedImages` 中多批历史图片（如 `#2287`、`#2341`、`#2719`、`#2741`、`#2801`–`#2808`、`#2831`、`#2832`）各自已经有**不同且明确的 `shotIdentity`**（例如 `manual-sh02-my5qepkz-zdvt5s`、`book-shot-21-bc92ec5b-...`），但它们入库时的历史字段 **`shotNo` 全都是 `"SH01"`**。

---

## 二、当前开发环境与并行隔离安排（必读红线）

### 1. 当前工作树全景（2026-12-31 实测）

| 工作树路径 | 分支 / 基线 | 状态与职责 |
|---|---|---|
| `/Users/yuandai/Documents/New project/drinking-time-local` | `main` (`daca4195`) | **唯一真实数据目录**（`.webdev` 软链到 `~/Library/Application Support/Drinking Time/local-data`）与共享 `node_modules` |
| `/Users/yuandai/Documents/New project/dt-worktrees/story-dev-20261228` | `feat/story-dev-20261228` | **对话 A 占用**，正在运行 `http://localhost:3000`；当前有约 **60+ 个未提交改动文件** |
| `/Users/yuandai/Documents/New project/dt-worktrees/frontend-20261228` | `feat/frontend-20261228` (`972305c7`) | **对话 B 占用**，严禁触碰 |
| `/private/tmp/dt-aesthetics-1229`、`/private/tmp/sg-*`、`story-send-20261230/B-web` 等 | 各类 `codex/*`、`feat/wechat-collab-1230` | **其他会话占用**，严禁触碰 |

### 2. 与对话 A 当前未提交改动的 6 个重叠热点文件
对话 A 目前已修改（尚未 commit）：
1. `server/services/storyMaterials.ts`
2. `server/services/imageAssets.ts`
3. `client/src/features/creationEditor/warehouseShotMedia.ts`
4. `client/src/features/creationEditor/views/MaterialWarehousePanel.tsx`
5. `server/services/videoJobs.ts`
6. `server/services/videoPromptEngineering.ts`

### 3. 推荐启动方式（二选一，避免冲突）

- **模式 A（推荐 · 零冲突）**
  - 先请用户批准对话 A 将 `feat/story-dev-20261228` 做一次本地阶段性 commit（不 push `main`）。
  - 然后基于该 commit 新建独立 worktree 与分支：
    ```bash
    git -C "/Users/yuandai/Documents/New project/drinking-time-local" worktree add \
      -b feat/scene-and-shot-binding-20261231 \
      "/Users/yuandai/Documents/New project/dt-worktrees/scene-and-shot-binding-20261231" \
      feat/story-dev-20261228
    ln -s "/Users/yuandai/Documents/New project/drinking-time-local/node_modules" \
      "/Users/yuandai/Documents/New project/dt-worktrees/scene-and-shot-binding-20261231/node_modules"
    ```
  - 这样可以直接在对话 A 最新修复（转场、多选、动态 `第X镜 · 第Y秒`、3D 天空约束）之上直接改动上述 6 个文件。

- **模式 B（立即并行开工 · 稍后薄接线）**
  - 若不想等待对话 A commit，则从 `main`（`daca4195`）切出独立 worktree `/Users/yuandai/Documents/New project/dt-worktrees/scene-and-shot-binding-20261231`（分支 `feat/scene-and-shot-binding-20261231`），同样软链共享 `node_modules`。
  - 第一阶段**只新增独立模块与单测**，**暂不碰**上述 6 个已被对话 A 修改的文件：
    - `shared/shotImageOwnership.ts` + `.test.ts`（工作包 1 纯归属判定）
    - `shared/startEndFrameConsistency.ts` + `.test.ts`（工作包 3 顺序解析 + 一致性判定）
    - `server/services/startEndFramePreflight.ts` + `.test.ts`（工作包 3 提交前校验）
  - 待对话 A 阶段性合入/commit 后，再执行薄接线（工作包 1、2、3 接入 6 个热点文件）。

### 4. 硬性协作与安全红线
1. **3000 端口单写入铁律**：严禁擅自杀掉、重启 `http://localhost:3000`，严禁直接写 `drinking-time-local/.webdev/` 下的真实数据。
2. **禁止删除或重装 `node_modules` 软链**。
3. **开工登记**：动代码前先在 `docs/handoff/SESSION-BOARD.md` 的「当前在场」登记分支、worktree 和拟改文件；收工后销号。
4. **极简交互与代码收敛规范**：默认**零净增常驻按钮、开关或工具栏**；文案保持纯中文短标签；每次改动必须清理被替代的旧分支/死代码/无用 import 并重跑 `pnpm check` 与相关单测。
5. **付费模型红线**：任何真实付费 API（生图/生视频/TTS/音乐/视觉大模型）调用前，必须先列明模型、参数与人民币报价，等用户针对当单明确回复「确认」后再发起。
6. **Git / 发布边界**：未经用户明确指示，不 commit/push `main`、不部署生产。

---

## 三、工作包 1：图片与镜头强绑定（随镜头增删改序动态同步）

### 1. 已定位的 3 处根因
1. **已有合法 `shotIdentity` 时仍被历史 `shotNo: "SH01"` 拉去重叠匹配**
   - `server/services/storyMaterials.ts:921-929`：调用 `keysOverlap(shotMaterialKeys(...), shotIdentityMatchKeys(image.shotIdentity, shotNoFromCanonical(image.canonicalShotNo ?? image.rawShotNo)))`。
   - `server/services/imageAssets.ts:116-135`：当 `image.shotIdentity` 与当前镜头列表不匹配或缺失时，会回退按 `canonicalShotNo`（如历史 `"SH01"`）分配归属。
   - 此外 `shared/shotIdentity.ts:133-152` 的 `shotIdentityMatchKeys` 会给非 `manual-` ID 生成 `sh01` / `shot-01` / `legacy-sh01-shot` 等别名；一旦插入新镜导致镜号平移，旧 `SH01` 图片就会被误判给新第 1 镜。
2. **V2 叠层只需重叠 1 帧就吞并 V1 全量图片**
   - `client/src/features/creationEditor/warehouseShotMedia.ts:122-151, 235-254`：`overlappingBaseShotIds` 仅判断 `bStart < tEnd && bStart + bDur > tStart`。例如新第 1 镜（`0..90`, `L=1`）只和第 4 镜（`84..265`, `L=0`）重叠 **6 帧**，以及第 2 镜（`0..28`, `L=0`），结果把**第 2 镜和第 4 镜的所有图片与关联图**全并进了 `第 01 镜` 组！
   - 同时需复核 `server/services/storyMaterials.ts:873-887` 的 `imageLineageIds` 是否会顺着 `parentImageId` 跨镜头把旧图拽进新镜头。
3. **素材库卡片标签绑定在分组上而非每张图自己的权威镜头上**
   - `client/src/features/creationEditor/views/MaterialWarehousePanel.tsx:860-905` 与 `client/src/features/creationEditor/warehouseShotMedia.ts:393-427`（`formatWarehouseShotTimingLabel`）：须确保卡片渲染的 `第X镜 · 第Y秒` 严格取自**该图片自身当前的 `shotIdentity` / `stableShotId`** 去查实时 `shots` 与 `timelineRows`，而不是取当前打开的分组 header（否则只要窜组就一定被错标成 `第1镜 · 第0秒`）。

### 2. 改造要求
1. **单权威归属规则（建议抽纯函数 `shared/shotImageOwnership.ts`）**：
   - 优先级：`显式用户重归类 / 现役 image.shotIdentity（且存在于当前 live shots）` → `显式时间线引用（referencedImageId / imageClips / take.sourceImageId）` → 仅当 **`image.shotIdentity` 为空**（纯历史遗留）时才允许回退 `canonicalShotNo` 兼容。
   - **禁止**对已持有合法 `shotIdentity` 的图片再用 `canonicalShotNo` / `rawShotNo` / `sh01` 别名做 `keysOverlap` 匹配。
2. **收紧 `overlappingBaseShotIds`（`warehouseShotMedia.ts`）**：
   - 不再“重叠 1 帧就吞并整个 V1 镜头图库”。改为仅在重叠比例足够高（如占目标镜头时长 `>= 50%` 或用户显式迁移/复制过）时才作为**次要关联**提示，且默认不把被覆盖 V1 镜头的全量历史图冒充为当前新镜头的归属图。
   - 若用户确实想在任意镜头下使用别镜图片，**必须保留自由选用/拖入/渲染的能力**（不得因为图片不属于该镜头而禁止渲染）。
3. **动态实时命名（`formatWarehouseShotTimingLabel`）**：
   - 每张卡片均以自身权威 `stableShotId` 实时查询当前 `shots` 的 `shotNo` 和 `timelineRows` 的 `startFrame`（`Math.round(startFrame / 30)`），输出 `第X镜 · 第Y秒`。
   - **未归类图片不显示镜号/秒数标签**；归属变更或镜头插删重排后，标签无需改库即可自动跟着变。
4. **收尾排查**：核查 `server/services/libraryImageShots.ts` 中 `shotConversationMedia` / `messages` 的 `libraryShotIds` 仅作为检索关联展示，不覆盖图片自己的 `shotIdentity` 与卡片 `第X镜 · 第Y秒` 标签。

---

## 四、工作包 2：跨关键帧「统一场景空间定位」闭环

### 1. 复用既有资产（严禁另起炉灶）
仓库已存在三份场景/空间基础设施，务必在其上收敛扩展：
- `shared/shotSpatialAnchor.ts`：`selectWidestEstablishingAnchor`、`isExplicitSceneSwitchText`
- `shared/shotSpatialMemory.ts`：`ShotSpatialMemoryEntry`、`readShotSpatialMemoryList`、`upsertShotSpatialMemory`（落 `story.body.shotSpatialMemory`）
- `server/services/shotSceneReading.ts`：`sceneReadingBasis`、`analyzeShotScene`（`shotSceneDirections`）

### 2. 改造要求
1. **统一场次/场景锚点**：
   - 当某张关键帧被用户定稿采用，或用户像 `#2832` 那样明确“保留城墙和人物，地面增加防御工事”时，将**最新确认的场景空间摘要**（固定建筑方位、地平线/天空特征、**新增/既有地面道具与工事清单**、主体朝向与距离）回写进 `shotSpatialMemory`（或同场景共享记录）。
   - 对于 `#2831 -> #2832` 这种“同一景别增改物件”的操作，**标记其血缘关系与场景变更状态**（如 `sceneRevision` 递增或标记 `parentImageId` 变更了静态场景物件）。
2. **明确区分两种生图意图**：
   - **改场景物件**（如“地面加拒马/防御工事”）：允许增删静态物件，生成新场景基准版本；后续若要画本镜另一机位，**必须以最新基准（`#2832`）作为场景锚点**，不再回头拿无工事的旧图 `#2831`。
   - **同场景换机位**（如“拉远/推进/俯视/跟拍到城门下”）：自动挂载最新定稿的场景基准图与 `shotSpatialMemory` 约束，明确要求**保留全部已登记的固定建筑与地面工事在对应 3D 透视位置上**，严禁物件消失或凭空增删。
3. **修复 `promptDraft` 污染**：
   - 实测第 2 镜 `shot.promptDraft` 存进了整段英文生图模板头（`Compose a NEW camera angle...`），被原样截断喂进了 `videoPromptDirector` 的 `narrativeBeat`。应在构造 `narrativeBeat` 与写回 `shot` 时剥离这类系统模板头，仅保留真实中文场景描述。

---

## 五、工作包 3：首尾帧顺序解析 + 提交前一致性体检（Pre-flight）

### 1. 自动识别首尾帧顺序并清洗槽位词
- 新增纯函数（放 `shared/startEndFrameConsistency.ts`）：
  - `resolveStartEndFrameOrder(input: { prompt: string; firstImageId: number; lastImageId: number })`
  - 识别常见中文/英文反转意图：`从图二到图一`、`图2到图1`、`图二→图一`、`从第二张到第一张`、`由图2向图1`、`start from image 2 to image 1` 等。
  - 命中反转时自动交换实际提交给视频供应商的 `imageId` 与 `nextReferenceImageId`，并保留一个 `swapped: true` 说明给报价卡/日志展示：`首帧 #2832 → 尾帧 #2831（已按你的描述调换顺序）`。
  - 在 `server/services/videoPromptEngineering.ts` 的 `sanitizeStartEndUserPrompt` 中，顺手清洗 `从图二到图一` / `从图一到图二` / `图1到图2` 等槽位指代词（只保留运镜与主体动作，如 `相机跟踪战士骑马`）。
  - 接线点：`server/services/videoJobs.ts`（`submit` 前）与 `server/services/startEndShotVideoWorkflow.ts`。

### 2. 提交扣费前「首尾帧一致性体检」（免费/本地优先）
- 新增 `server/services/startEndFramePreflight.ts`（并在 `shared/startEndFrameConsistency.ts` 存放纯规则判定）：
  - 在 **报价确认卡 / 提交扣费前** 执行零成本体检（不擅自调用付费视觉大模型）：
    1. **血缘与改图检测**：检查两图是否存在 `parentImageId` 直接/间接改图关系，或两图 `prompt` 中包含明显静态物件增删指令（如 `加/增加/添加/去掉/移除/删除` + 物件词，如 `防御/工事/拒马/城墙/建筑/车辆`）且未表达机位切换。
    2. **本地像素/结构差分（复用既有 `ffmpeg` 或 sharp/canvas 能力）**：若两图在天际线/城墙/山体等大结构高度重合，但中下部地面区域发生大面积局部纹理/边缘突变（典型“同机位改图前后”特征），判定为 `high-risk-static-mutation`。
  - **UI 呈现（严格遵守极简规范 · 零净增常驻按钮）**：
    - 仅在既有视频报价确认卡内**按需浮现**一条简短警告 + 两个复用现有提交路径的选项（不新增常驻工具栏或按钮）：
      > **检测到首尾帧可能不是同一场景的两机位**（例如一帧地面为空、另一帧新增大量物体），直接首尾帧渲染容易导致整场变形。
      > 建议：`仅用 #2832 单图运镜`（默认推荐）或 `基于 #2832 重新生成同场景另一机位`；用户明确确认后仍可继续原首尾帧提交。
- **可选增强（须走报价授权）**：仅当用户主动点击复核或本地置信度低时，才提示付费视觉大模型精审，严禁后台静默扣费。

---

## 六、实施顺序、验收标准与回归清单

### 建议执行顺序
1. **阶段 1（工作包 1）**：实现 `shared/shotImageOwnership.ts` + 接入 `storyMaterials.ts` / `imageAssets.ts` / `warehouseShotMedia.ts` / `MaterialWarehousePanel.tsx`，先解决《满城》新第 01 镜窜图与动态 `第X镜 · 第Y秒` 错标。
2. **阶段 2（工作包 3）**：实现 `shared/startEndFrameConsistency.ts` + `server/services/startEndFramePreflight.ts` + `sanitizeStartEndUserPrompt` 扩展，立刻拦住 Take #1797 同类废片并修掉 `从图二到图一` 顺序反转。
3. **阶段 3（工作包 2）**：收敛扩展 `shotSpatialAnchor.ts` / `shotSpatialMemory.ts` / `shotSceneReading.ts`，实现跨关键帧固定物件继承与 `promptDraft` 模板头剥离。

### 必跑验证与红线
- **单测要求**（先写失败用例再改实现）：
  - `shared/shotImageOwnership.test.ts`：
    - 已有合法 `shotIdentity` 但 `rawShotNo === "SH01"` 的图片，在插入新第 1 镜后**不得**出现在新第 1 镜下。
    - 镜头重排/插删后，同一张图的 `formatWarehouseShotTimingLabel` 动态从 `第1镜 · 第0秒` 更新为新 `第X镜 · 第Y秒`。
    - 无 `shotIdentity` 的未归类图片不显示镜号标签，且仍可被任意镜头自由选用渲染。
    - V2 与 V1 仅重叠 6 帧（<50%）时，V2 新镜头分组不吞并 V1 镜头的全量历史图。
  - `shared/startEndFrameConsistency.test.ts`：
    - `从图二到图一相机跟踪战士骑马` → `swapped: true`，`#2832` 为首帧、`#2831` 为尾帧，清洗后 prompt 不再残留 `从图二到图一`。
    - 命中“同地改图前后（#2831 vs #2832 特征）”时返回 `high-risk-static-mutation` 风险警告与单图运镜建议。
  - `shotSpatialAnchor` / `shotSpatialMemory` / `videoPromptEngineering` / `storyMaterials` / `warehouseShotMedia` / `MaterialWarehousePanel` 既有测试全绿。
- **类型与边界检查**：
  - `pnpm check` 必须 0 错误。
  - 关注 `client/src/architecture-boundaries.test.ts` 热点文件行数上限（当前：`EditingNleWorkspace.tsx` 3047/3050、`StoryboardEditRow.tsx` 3962/4030、`CreationEditorContext.tsx` 4276/4329）。注：该测试集此前在 `WechatOriginals.tsx` / `CollaborationReviewDialog.tsx` 有 1 条既有无关 query invalidate 失败，不要误修或引入新失败。
- **只读数据回放验收**：
  - 用真实《满城》`storyId: 1226` 做只读 dry-run：
    1. 验证新第 01 镜 `manual-sh02-mybk6zkt-ozuqh6` 下不再窜入第 2/3/4 镜的历史 `SH01` 图片。
    2. 验证 `#2831` + `#2832` 配 `从图二到图一相机跟踪战士骑马` 会被自动调换顺序、清洗槽位词，并在预检中被识别为高风险“改图前后”。
- **收尾交付说明**：简明汇报前端控件是否零净增、清理了哪些旧分支/死代码/无用引用，以及所有测试与 `pnpm check` 结果。
