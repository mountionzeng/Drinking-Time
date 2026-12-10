// Serve a built editor against a disposable story, using its real tRPC router and chapter store.
// Run via scripts/verify-book-edition.mjs. No business data or provider transport is used.
import express from "express";
import superjson from "superjson";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { museumArticleBlocks } from "../../shared/testFixtures/bookIllustration";
import type {
  ManuscriptContent,
  ManuscriptVersion,
} from "../../shared/bookWorkflow";

const assets = path.resolve(process.argv[2]);
const root = await mkdtemp(path.join(tmpdir(), "edition-story-"));
process.chdir(root);
Object.assign(process.env, {
  NODE_ENV: "test",
  DATABASE_URL: "",
  LOCAL_PERSIST_PATH: path.join(root, "story.json"),
  LOCAL_PROMPT_LINEAGE_PATH: "",
  LOCAL_EDIT_SNAPSHOTS_PATH: "",
  LOCAL_IMAGE_DIR: path.join(root, "images"),
  CHAPTER_MEDIA_DIR: path.join(root, "chapters"),
  CHAPTER_PACKAGE_ENABLED: "true",
  IMAGE_TASK_ASYNC_SUBMIT: "0",
  IMAGE_TASK_WORKER_ENABLED: "0",
});
const outbound: string[] = [];
globalThis.fetch = async () => {
  outbound.push("fetch");
  throw Error("External transport disabled in edition fixture");
};
const { appRouter } = await import("../../server/routers");
const { createStory, getStoryById, updateStory } = await import(
  "../../server/repositories/stories"
);
const { insertChapter, getChapter, saveChapterContent } = await import(
  "../../server/repositories/chapters"
);
const { upsertUser, getUserByOpenId } = await import(
  "../../server/repositories/users"
);
const { memoryState } = await import("../../server/repositories/runtime");
const { createGeneratedImage } = await import(
  "../../server/repositories/images"
);
const { emptyBookWorkflow, readBookWorkflow } = await import(
  "../../shared/bookWorkflow"
);
const { jsonRecord } = await import("../../server/repositories/storyValues");
const openId = "qa-edition";
await upsertUser({ openId, name: "合成作者", loginMethod: "manus" });
const user = (await getUserByOpenId(openId))!;
const story = await createStory({
  userId: user.id,
  title: "美术馆的第 03 镜",
  body: {},
});
const scope = { userId: user.id, storyId: story.id };
function manuscript(id: string, item: string): ManuscriptContent {
  const rows = [
    "一楼",
    "二楼",
    "展柜",
    "画面｜第1张：窗台上的画轴。",
    "画面｜第2张：" + item + "。",
  ];
  return {
    title: "开馆",
    layout: null,
    blocks: {
      body: rows.join("\n"),
      manuscriptKind: "storyboard",
      writingStyle: ["first", "second", "third", "one", "two"].map(
        (key, i) => ({
          id: id + "-" + key,
          format: i < 3 ? "shot" : "text",
          parentId: i < 3 ? null : id + "-third",
          collapsed: false,
          lineCount: 1,
        })
      ),
      blockIds: [],
      images: {},
      illustrations: [],
      containsAiText: false,
      settings: null,
      coverKey: null,
      bodyTextureKey: null,
    },
  };
}
const working = manuscript("working", "桌上放着茶杯"),
  history = manuscript("history", "窗边摆着花瓶");
const chapter = await insertChapter({ ...scope, content: {...working,title:"开馆初稿"} });
await saveChapterContent({id:chapter.id,userId:user.id,expectedVersion:chapter.version,
  content:{title:working.title},reason:"manual"});
const prose = "美术馆今天开门。";
const illustrationRows = museumArticleBlocks();
const alternate = manuscript("alternate", "柜中摆着青瓷碗");
alternate.title = "单镜青瓷碗";
alternate.blocks.body = alternate.blocks.body.split("\n").slice(2).join("\n");
alternate.blocks.writingStyle = alternate.blocks.writingStyle!.slice(2);
alternate.blocks.shotTextOrigin = { shotId: "museum-3", trialId: randomUUID(), source: "单镜试稿", shotNo: 3 };
const alternateChapter = await insertChapter({ ...scope, content: alternate });
const ordinary = await insertChapter({
  ...scope,
  content: {
    ...working,
    title: "开馆手记",
    blocks: {
      ...working.blocks,
      manuscriptKind: "text",
      body: [prose,...illustrationRows.map(row=>row.text)].join("\n"),
      writingStyle: [
        {
          id: "ordinary",
          format: "text",
          parentId: null,
          collapsed: false,
          lineCount: 1,
        },
        ...illustrationRows.map(({text,...style})=>({...style,collapsed:false})),
      ],
    },
  },
});
const actor = { userId: user.id, name: "合成作者" };
const version: ManuscriptVersion = {
  id: "museum-history",
  kind: "storyboard",
  number: 1,
  name: "美术馆 V1",
  createdAt: 1,
  intent: { purpose: "验收", audience: "作者", platform: "本机" },
  author: actor,
  confirmedBy: actor,
  aiAssisted: false,
  summary: "旧稿花瓶",
  chapters: [history],
  fingerprint: "fixture-history",
};
const workflow = { ...emptyBookWorkflow(), versions: [version] };
const image = await createGeneratedImage({
  ...scope,
  imageUrl: "/uploads/edition-catalog.png",
  isCurrent: false,
});
const requestId = randomUUID(),
  originalId = randomUUID();
const picture = { chapterId: chapter.id, moduleId: "working-two" };
const compositionId = randomUUID(), archivedId = randomUUID(), batchId = randomUUID();
const illustrationSources = [{id:"ordinary",text:prose},{id:"old-image",text:"![图片](/uploads/missing-reference.png)"}];
const composition = {
  id:compositionId, requestId:randomUUID(), createdAt:Date.now(), chapterId:ordinary.id,
  moduleId:"composition:"+createHash("sha256").update(JSON.stringify(illustrationSources.map(s=>s.id).sort())).digest("hex").slice(0,40),
  provider:"gpt-image",status:"failed",sourceHash:"illustration",candidates:[],error:"合成插图失败",
  composition:{sources:illustrationSources,instructions:["画一张美术馆插图"],estimatedCny:1,previousTaskId:null,billingOperationId:null},
};
const archivedShot = {stableShotId:"former-museum-3",shotNo:3,label:"03",brief:"旧展厅的一盏铜灯",adaptation:"淡彩",requestId:archivedId};
const uncertainShot = {...archivedShot,stableShotId:"former-museum-2",shotNo:2,label:"02",requestId:randomUUID()};
const pendingComposition = {...composition,id:randomUUID(),requestId:randomUUID(),status:"unknown",error:"回执待核对",
  moduleId:"composition:"+createHash("sha256").update(JSON.stringify(["ordinary"])).digest("hex").slice(0,40),
  composition:{...composition.composition,sources:[illustrationSources[0]]}};
const task = {
  id: originalId,
  requestId,
  ...picture,
  shotModuleId: "working-third",
  createdAt: 1,
  status: "failed",
  provider: "midjourney",
  sourceHash: createHash("sha256")
    .update("画面｜第2张：桌上放着茶杯。")
    .digest("hex"),
  candidates: [],
  error: "合成失败记录",
  creation: {
    description: "桌上放着茶杯。",
    references: { continuityImageIds: [image.id] },
  },
};
await updateStory(story.id, user.id, {
  body: {
    bookWorkflow: workflow,
    bookModuleImageTasks: [task,composition,pendingComposition],
    artPreviewBatches:[{id:batchId,version:4,createdAt:Date.now(),editorId:user.id,editorName:"合成作者",instruction:"为旧展厅试图",
      sourceHash:"archived",baselineImageId:null,musicContext:"",estimatedCny:0.68,shots:[archivedShot,uncertainShot]}],
    storyboardImageTasks:[{id:randomUUID(),createdAt:Date.now(),requestId:archivedId,shotIdentity:"preview:"+batchId+":"+archivedShot.stableShotId,
      status:"failed",result:{status:"error",error:"合成历史镜头失败"}},
      {id:randomUUID(),createdAt:Date.now(),requestId:uncertainShot.requestId,shotIdentity:"preview:"+batchId+":"+uncertainShot.stableShotId,
        status:"unknown",result:{status:"error",submissionUncertain:true,error:"回执待核对"}}],
    shots: ["一楼", "二楼", "展柜"].map((subject, i) => {
      const key = "working-" + ["first", "second", "third"][i];
      return {
        shotNo: i + 1,
        stableShotId: "museum-" + (i + 1),
        subject,
        scriptText: subject,
        promptDraft: i === 2 ? "桌上放着茶杯。" : subject,
        publishingVideo: {
          draftShotId: "book-shot-" + chapter.id + "-" + key,
          sourceModuleIds: (i === 2
            ? [key, "working-one", "working-two"]
            : [key]
          ).map(id => chapter.id + ":" + id),
        },
      };
    }),
  },
});
const job = {
  id: "museum-failed",
  ...scope,
  kind: "image",
  state: "failed",
  shotId: "museum-3",
  requestId,
  startedAt: Date.now(),
  error: "合成失败记录",
  bookPicture: { ...picture, receiptHeading: "第 03 镜 · 第 2 张" },
};
const app = express();
app.get(["/uploads/edition-catalog.png","/api/images/a.png"], (_req, res) => res.type("png").send(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9ZF12YAAAAAASUVORK5CYII=", "base64")));
const mutations: string[] = [];
const quoteInputs: unknown[] = [];
const visualInputs: unknown[] = [];
const reads = new Set(
  `almanac.today artSystems.previewRead auth.me bookMedia.compositionHistory bookMedia.compositionRetryBasis bookMedia.feedbackHistory
  bookMedia.composition bookVideo.list bookVideo.renderPlacements bookWorkflow.get bookWorkflow.liveWriting chapterDelivery.status chapters.bookEntry chapters.candidates
  chapters.enabled chapters.get chapters.list chapters.sharingHistory chapters.shotPictures chapters.version chapters.versions computeAccount.balance
  creationAgent.frameReview.history creationAgent.imageProviderStatus creationAgent.maskSelectionCapabilities
  creationAgent.shotVideoProviderStatus creationAgent.timelineExportStatus emotionAnalysis.getProfile emotionAnalysis.listDailyLetters
  memorySpace.activity project.getOrCreateDefault project.list promptLineage.getStoryProjection publishingDraft.finishedProduct
  publishingDraft.read publishingDraft.storyboardCoverReferences reference.list shotTextTrials.manuscript storyAgent.chatImageRevisions
  storyAgent.storyGet storyAgent.storyImages storyAgent.storyList storyAgent.storyMaterialState storyAgent.storyVideoAssets storyAgent.warehouseImageAttempts
  storyAgent.bookModuleImageTask storyAgent.bookModuleVisualBasis storyAgent.bookPictureRetryBasis storyContextShare.backStatus storyContextShare.shareBackInbox storyContextShare.source
  storyConversation.list storyMailbox.peerVideoTracks textDrafts.read timelineMedia.audioAssetLibrary timelineMedia.narrationCandidates
  timelineMedia.versions videoWorkflow.get visualAssets.read`.split(/\s+/)
);
const writes = new Set([
  "bookMedia.refreshComposition",
  "storyAgent.recoverStoryboardImage",
  "chapters.editShotPlacement",
  "chapters.save",
  "adminUsers.journeySignal",
  "storyAgent.storyUpsert",
  "accessAnalytics.heartbeat",
  "auth.claimLoginGift",
  "creationAgent.activateVisualEditSession",
]);
app.use((req, res, next) => {
  if (
    req.hostname !== "127.0.0.1" ||
    (req.headers.origin && req.headers.origin !== "http://" + req.headers.host)
  ) {
    res.sendStatus(403);
    return;
  }
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-src 'none'"
  );
  next();
});
let nextRelease: string | undefined;
app.post("/qa-release/advance", (_req, res) => {
  nextRelease ??= randomUUID();
  res.json({ version: nextRelease });
});
app.get("/app-release.json", (_req, res, next) => {
  if (nextRelease) res.set("Cache-Control", "no-store").json({ version: nextRelease });
  else next();
});
app.get("/qa-state", async (_req, res) => {
  const saved = await getChapter(chapter.id, user.id);
  const alternateSaved = await getChapter(alternateChapter.id, user.id);
  const body = jsonRecord((await getStoryById(story.id, user.id))?.body);
  res.json({
    storyId: story.id,
    chapterId: chapter.id,
    alternateId: alternateChapter.id,
    alternateBody: alternateSaved?.blocks.body,
    alternateVersion: alternateSaved?.version,
    ordinaryChapterId: ordinary.id,
    userId: user.id,
    requestId,
    originalId,
    referenceId: image.id,
    job,
    body: saved?.blocks.body,
    history: readBookWorkflow(body.bookWorkflow).versions[0].chapters[0].blocks
      .body,
    receipt: Array.isArray(body.bookModuleImageTasks)
      ? body.bookModuleImageTasks[0]
      : null,
    quotes: quoteInputs,
    visualInputs,
    mutations,
    holds: memoryState.creditHolds.length,
    attempts: memoryState.providerAttempts.length,
    outbound,
  });
});
app.use(
  "/api/trpc",
  (req, res, next) => {
    const operations = req.path.slice(1).split(",");
    const allowed = req.method === "POST" ? writes : reads;
    if (req.method === "POST") mutations.push(...operations);
    if (!operations.every(op => allowed.has(op))) {
      if (operations.some(op => ["storyAgent.warehouseImageAttempts","artSystems.previewRead","bookMedia.compositionRetryBasis","storyAgent.bookPictureRetryBasis"].includes(op)))
        console.error("Unsupported operations in receipt batch",operations.filter(op => !allowed.has(op)));
      res.sendStatus(404);
      return;
    }
    operations.forEach((op, idx) => {
      const inputs = op === "storyAgent.bookPictureRetryBasis" ? quoteInputs
        : op === "storyAgent.bookModuleVisualBasis" ? visualInputs : undefined;
      if (inputs) {
        const input = JSON.parse(String(req.query.input));
        inputs.push(superjson.deserialize(req.query.batch ? input[idx] : input));
      }
    });
    next();
  },
  createExpressMiddleware({
    router: appRouter,
    createContext: ({ req, res }) => ({ req, res, user }),
  })
);
app.use("/api", (_req, res) => {
  res.sendStatus(404);
});
app.use(express.static(assets));
app.get("/editing", (_req, res) => {
  res.sendFile(path.join(assets, "index.html"));
});
const server = app.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (address && typeof address !== "string")
    console.log("EDITION_QA http://127.0.0.1:" + address.port);
});
process.on("SIGTERM", () => {
  server.closeAllConnections();
  server.close(() => {
    void rm(root, { recursive: true, force: true }).finally(() =>
      process.exit()
    );
  });
});
