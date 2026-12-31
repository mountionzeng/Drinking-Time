/** Shared storage runtime: one connection, one local state, one set of write queues. */
import { drizzle } from "drizzle-orm/mysql2";
import { constants as fsConstants } from "node:fs";
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { VIDEO_EDIT_HISTORY_LIMIT } from "../../shared/videoEditHistory";
import { createKeyedSerialLock } from "../utils/keyedSerialLock";
import {
  User,
  MaterialCapture,
  MaterialCaptureToken,
  AdminUserLabel,
  FeedbackPost,
  AccountMemorySpace,
  StoryMailboxContact,
  StoryMailboxHandoff,
  StoryMailboxWechatBinding,
  StoryMailboxThread,
  StoryMailboxEntry,
  AccessSession,
  Project,
  Reference,
  Shot,
  AnalysisResult,
  EmotionAnalysisProfile,
  EmotionDailyLetter,
  Story,
  StoryContextShare,
  ArtworkShare,
  StoryContextShareImport,
  StoryChapter,
  StoryChapterVersion,
  ChapterExport,
  ChapterImport,
  ChapterReturnCandidate,
  ChapterPackageRecord,
  ChapterDelivery,
  ChapterDeliveryAsset,
  StorySoundWorkspaceRecord,
  StorySoundPlanVersionRecord,
  StorySoundRowOperationRecord,
  StoryVoiceProfileRecord,
  StoryVoiceActivationOperationRecord,
  EditSnapshot,
  SemanticAnnotation,
  GeneratedImage,
  PreviewMaskedImageOperation,
  TimelineFrameExtractionOperation,
  StoryAudioAsset,
  StoryAudioImportOperation,
  ImageSignal,
  VideoTake,
  VideoTakeRange,
  VideoTimelineSelection,
  StoryTimeline,
  ShotDerivationDraft,
  StoryOperation,
  EmailOtp,
  InviteCode,
  CreditAccount,
  CreditLedgerEntry,
  CreditHold,
  BillingOperation,
  ProviderAttempt,
  AccountIdentity,
  AccountCredential,
  DevicePairingCode,
  AccountVerificationChallenge,
  AccountRateLimit,
  PhoneLoginChallenge,
  MemoryCard,
  DownstreamRegenerationCandidateRow,
} from "../../drizzle/schema";
import {
  createEmptyPromptLineageLocalState,
  normalizePromptLineageLocalState,
  type PromptLineageLocalState,
  type PromptCompilationHead,
} from "../../shared/promptLineage";
import {
  createEmptyPersonalMemoryLocalState,
  normalizePersonalMemoryLocalState,
} from "../../shared/personalMemory";
export type PlatformRegistrationChallenge = {
  id: string;
  browserHash: string;
  openIdHash: string;
  name: string | null;
  loginMethod: string | null;
  expiresAt: number;
  consumedAt: number | null;
  otp: {
    channel: "email" | "phone";
    subjectHash: string;
    codeHash: string;
    expiresAt: number;
    attempts: number;
  } | null;
};

export const transientState = {
  memoryVideoTakeSubmissionClaimQueue: Promise.resolve() as Promise<void>,
  memoryInviteClaimQueue: Promise.resolve() as Promise<void>,
  memoryEmailOtps: [] as EmailOtp[],
  nextMemoryEmailOtpId: 1,
  platformRegistrationChallenges: [] as PlatformRegistrationChallenge[],
};

let _db: ReturnType<typeof drizzle> | null = null;

let mysqlModeLogged = false;

let localPersistModeLogged = false;

export const LEGACY_GUEST_OPEN_ID = "local-guest";

function createEmptyMemoryCollections() {
  return {
    materialCaptures: [] as MaterialCapture[],
    materialCaptureTokens: [] as MaterialCaptureToken[],
    adminUserLabels: [] as AdminUserLabel[],
    accountMemorySpaces: [] as AccountMemorySpace[],
    storyMailboxHandoffs: [] as StoryMailboxHandoff[],
    pendingMailboxCopies: [] as { subjectHash: string; storyId: string }[],
    storyMailboxWechatBindings: [] as StoryMailboxWechatBinding[],
    storyMailboxContacts: [] as StoryMailboxContact[],
    storyMailboxThreads: [] as StoryMailboxThread[],
    storyMailboxEntries: [] as StoryMailboxEntry[],
    feedbackPosts: [] as FeedbackPost[],
    memoryCards: [] as MemoryCard[],
    downstreamRegenerationCandidates: [] as DownstreamRegenerationCandidateRow[],
    users: [] as User[],
    accessSessions: [] as AccessSession[],
    projects: [] as Project[],
    references: [] as Reference[],
    shots: [] as Shot[],
    analysisResults: [] as AnalysisResult[],
    emotionAnalysisProfiles: [] as EmotionAnalysisProfile[],
    emotionDailyLetters: [] as EmotionDailyLetter[],
    stories: [] as Story[],
    storyContextShares: [] as StoryContextShare[],
    artworkShares: [] as ArtworkShare[],
    storyContextShareImports: [] as StoryContextShareImport[],
    storyChapters: [] as StoryChapter[],
    storyChapterVersions: [] as StoryChapterVersion[],
    chapterExports: [] as ChapterExport[],
    chapterImports: [] as ChapterImport[],
    chapterReturnCandidates: [] as ChapterReturnCandidate[],
    chapterPackages: [] as ChapterPackageRecord[],
    chapterDeliveries: [] as ChapterDelivery[],
    chapterDeliveryAssets: [] as ChapterDeliveryAsset[],
    storySoundWorkspaces: [] as StorySoundWorkspaceRecord[],
    storySoundPlanVersions: [] as StorySoundPlanVersionRecord[],
    storySoundRowOperations: [] as StorySoundRowOperationRecord[],
    storyVoiceProfiles: [] as StoryVoiceProfileRecord[],
    storyVoiceActivationOperations: [] as StoryVoiceActivationOperationRecord[],
    editSnapshots: [] as EditSnapshot[],
    semanticAnnotations: [] as SemanticAnnotation[],
    generatedImages: [] as GeneratedImage[],
    previewMaskedImageOperations: [] as PreviewMaskedImageOperation[],
    timelineFrameExtractionOperations: [] as TimelineFrameExtractionOperation[],
    imageSignals: [] as ImageSignal[],
    videoTakes: [] as VideoTake[],
    videoTakeRanges: [] as VideoTakeRange[],
    videoTimelineSelections: [] as VideoTimelineSelection[],
    storyTimelines: [] as StoryTimeline[],
    storyAudioAssets: [] as StoryAudioAsset[],
    storyAudioImportOperations: [] as StoryAudioImportOperation[],
    shotDerivationDrafts: [] as ShotDerivationDraft[],
    storyOperations: [] as StoryOperation[],
    inviteCodes: [] as InviteCode[],
    creditAccounts: [] as CreditAccount[],
    creditLedgerEntries: [] as CreditLedgerEntry[],
    creditHolds: [] as CreditHold[],
    billingOperations: [] as BillingOperation[],
    providerAttempts: [] as ProviderAttempt[],
    accountIdentities: [] as AccountIdentity[],
    accountCredentials: [] as AccountCredential[],
    accountVerificationChallenges: [] as AccountVerificationChallenge[],
    phoneLoginChallenges: [] as PhoneLoginChallenge[],
    devicePairingCodes: [] as DevicePairingCode[],
    accountRateLimits: [] as AccountRateLimit[],
  };
}

// Persisted counter names are not uniformly singular forms of collection names.
// Keep the mapping explicit so loading old files cannot allocate duplicate IDs.
const memoryIdCollections = {
  storyChapter: "storyChapters",
  storyChapterVersion: "storyChapterVersions",
  chapterReturnCandidate: "chapterReturnCandidates",
  chapterDeliveryAsset: "chapterDeliveryAssets",
  user: "users",
  accessSession: "accessSessions",
  project: "projects",
  reference: "references",
  shot: "shots",
  analysisResult: "analysisResults",
  emotionAnalysisProfile: "emotionAnalysisProfiles",
  emotionDailyLetter: "emotionDailyLetters",
  story: "stories",
  storySoundWorkspace: "storySoundWorkspaces",
  storySoundPlanVersion: "storySoundPlanVersions",
  storySoundRowOperation: "storySoundRowOperations",
  storyVoiceProfile: "storyVoiceProfiles",
  storyVoiceActivationOperation: "storyVoiceActivationOperations",
  editSnapshot: "editSnapshots",
  semanticAnnotation: "semanticAnnotations",
  generatedImage: "generatedImages",
  previewMaskedImageOperation: "previewMaskedImageOperations",
  timelineFrameExtractionOperation: "timelineFrameExtractionOperations",
  imageSignal: "imageSignals",
  videoTake: "videoTakes",
  videoTakeRange: "videoTakeRanges",
  videoTimelineSelection: "videoTimelineSelections",
  storyTimeline: "storyTimelines",
  storyAudioAsset: "storyAudioAssets",
  storyAudioImportOperation: "storyAudioImportOperations",
  shotDerivationDraft: "shotDerivationDrafts",
  storyOperation: "storyOperations",
  inviteCode: "inviteCodes",
  creditAccount: "creditAccounts",
  creditLedgerEntry: "creditLedgerEntries",
  creditHold: "creditHolds",
  billingOperation: "billingOperations",
  providerAttempt: "providerAttempts",
  accountIdentity: "accountIdentities",
  accountCredential: "accountCredentials",
  accountVerificationChallenge: "accountVerificationChallenges",
  devicePairingCode: "devicePairingCodes",
  accountRateLimit: "accountRateLimits",
} as const satisfies Record<string, keyof ReturnType<typeof createEmptyMemoryCollections>>;

type MemoryNextIds = Record<keyof typeof memoryIdCollections, number>;

function createEmptyMemoryState() {
  return {
    ...createEmptyMemoryCollections(),
    promptLineage: createEmptyPromptLineageLocalState(),
    // Personal memory stays in the same atomic local-persist file.
    personalMemory: createEmptyPersonalMemoryLocalState(),
    nextIds: Object.fromEntries(
      Object.keys(memoryIdCollections).map(key => [key, 1])
    ) as MemoryNextIds,
  };
}

export type MemoryState = ReturnType<typeof createEmptyMemoryState>;
export const memoryState: MemoryState = createEmptyMemoryState();

export function nextMemoryId(type: keyof MemoryState["nextIds"]): number {
  const id = memoryState.nextIds[type];
  memoryState.nextIds[type] += 1;
  return id;
}

export function now(): Date {
  return new Date();
}

function localTempPath(targetPath: string): string {
  const suffix = `${process.pid}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2)}`;
  return `${targetPath}.${suffix}.tmp`;
}

export function applyDefinedValues(
  target: Record<string, unknown>,
  patch: Record<string, unknown>
) {
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) {
      target[key] = value;
    }
  }
}

// 默认真文件路径。测试 / 脚本只要没显式改 LOCAL_PERSIST_PATH，就会落在这里——
// 也正是 2026-06-01 被测试空状态原子覆盖掉的那一份。下面 persistCapturedMainPayload
// 里的「测试防误写」会拒绝在测试环境往这个默认真文件写，哪怕有人忘了隔离。
const DEFAULT_LOCAL_PERSIST_PATH = path.join(
  process.cwd(),
  ".webdev",
  "local-persist.json"
);

const LOCAL_PERSIST_PATH =
  process.env.LOCAL_PERSIST_PATH?.trim() || DEFAULT_LOCAL_PERSIST_PATH;

const DEFAULT_LOCAL_PROMPT_LINEAGE_PATH =
  LOCAL_PERSIST_PATH === DEFAULT_LOCAL_PERSIST_PATH
    ? path.join(path.dirname(LOCAL_PERSIST_PATH), "prompt-lineage-local.json")
    : `${LOCAL_PERSIST_PATH}.prompt-lineage.json`;

const DEFAULT_LOCAL_EDIT_SNAPSHOTS_PATH =
  LOCAL_PERSIST_PATH === DEFAULT_LOCAL_PERSIST_PATH
    ? path.join(path.dirname(LOCAL_PERSIST_PATH), "edit-snapshots-local.json")
    : `${LOCAL_PERSIST_PATH}.edit-snapshots.json`;

const DEFAULT_LOCAL_STORY_TIMELINES_DIR =
  LOCAL_PERSIST_PATH === DEFAULT_LOCAL_PERSIST_PATH
    ? path.join(path.dirname(LOCAL_PERSIST_PATH), "story-timelines-local")
    : `${LOCAL_PERSIST_PATH}.story-timelines`;

const LOCAL_PROMPT_LINEAGE_PATH =
  process.env.LOCAL_PROMPT_LINEAGE_PATH?.trim() ||
  DEFAULT_LOCAL_PROMPT_LINEAGE_PATH;

const LOCAL_EDIT_SNAPSHOTS_PATH =
  process.env.LOCAL_EDIT_SNAPSHOTS_PATH?.trim() ||
  DEFAULT_LOCAL_EDIT_SNAPSHOTS_PATH;

const LOCAL_STORY_TIMELINES_DIR =
  process.env.LOCAL_STORY_TIMELINES_DIR?.trim() ||
  DEFAULT_LOCAL_STORY_TIMELINES_DIR;

// ── 本地持久化安全网（2026-06-01 数据事故后加）──
// 文件模式是「每次改动整体重写 + 原子替换」。原子只防「写一半崩了」，不防
// 「完整地写空 / 写错」——今天就是后者：一份合法但空的 state 把 308KB 真数据
// 干净地替换掉了。这里加两层网：① 写前滚动备份（一次坏写最多丢上次备份之后那点）；
// ② 体积骤减时强制备份 + 大声告警，方便人发现。
const LOCAL_PERSIST_BACKUP_DIR = path.join(
  path.dirname(LOCAL_PERSIST_PATH),
  "backups"
);

const BACKUP_THROTTLE_MS = 60_000;
// 例行备份最密一分钟一次，避免高频写时刷屏
const BACKUP_KEEP = 50;
// 备份目录只留最近 50 份
const SHRINK_MIN_BYTES = 4096;
// 盘上原文件够大才判骤减，避免小→小误报
const SHRINK_RATIO = 0.4;
// 新内容 < 原文件 40% 视为骤减
let lastBackupAt = 0;

/** Last successfully written main-state JSON. Unchanged payloads skip rewrite/backup. */
let lastWrittenMainPayload: string | null = null;
let lastWrittenEditSnapshotsPayload: string | null = null;

type PersistedTimelineRevisionEntry = {
  ref: unknown;
  savedAt: number;
  payload: string;
};

type PersistedTimelineMediaVersionsEntry = {
  ref: unknown;
  payload: string;
};

type PersistedTimelineSidecarEntry = {
  rowRef: StoryTimeline | null;
  id: number;
  version: number;
  itemsRef: unknown;
  updatedAtMs: number;
  payload: string;
  migratedTiered: boolean;
};

type CapturedTimelineBundle = {
  key: string;
  rowRef: StoryTimeline;
  id: number;
  version: number;
  itemsRef: unknown;
  updatedAtMs: number;
  corePayload: string;
  revisions: Map<number, PersistedTimelineRevisionEntry> | null;
  mediaVersions: PersistedTimelineMediaVersionsEntry | null;
};

export type CapturedMemoryStateSnapshot = {
  mainPayload: string;
  timelineKeys: Set<string>;
  dirtyTimelines: CapturedTimelineBundle[];
};

const persistedTimelineSidecars = new Map<string, PersistedTimelineSidecarEntry>();
const persistedTimelineMediaVersions = new Map<
  string,
  PersistedTimelineMediaVersionsEntry
>();
const persistedTimelineRevisions = new Map<
  string,
  Map<number, PersistedTimelineRevisionEntry>
>();
let timelineSidecarWriteTail: Promise<void> = Promise.resolve();

function timelineRowKey(
  row: Pick<StoryTimeline, "id" | "storyId" | "userId">
): string {
  if (
    typeof row.storyId === "number" &&
    Number.isFinite(row.storyId) &&
    typeof row.userId === "number" &&
    Number.isFinite(row.userId)
  ) {
    return `${row.storyId}-${row.userId}`;
  }
  return `id-${row.id}`;
}

function timelineSidecarPathFromKey(key: string): string {
  return path.join(LOCAL_STORY_TIMELINES_DIR, `timeline-${key}.json`);
}

function timelineMediaVersionsPathFromKey(key: string): string {
  return path.join(LOCAL_STORY_TIMELINES_DIR, `media-versions-${key}.json`);
}

function timelineRevisionsDirFromKey(key: string): string {
  return path.join(LOCAL_STORY_TIMELINES_DIR, "revisions", key);
}

function timelineRevisionPathFromKey(key: string, version: number): string {
  return path.join(timelineRevisionsDirFromKey(key), `rev-${version}.json`);
}

function isPlainObjectRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isSplittableVideoEditHistory(
  value: unknown
): value is {
  schemaVersion: 1;
  revisions: Array<Record<string, unknown> & { version: number; savedAt?: unknown }>;
} {
  if (
    !isPlainObjectRecord(value) ||
    value.schemaVersion !== 1 ||
    !Array.isArray(value.revisions) ||
    value.revisions.length === 0
  ) {
    return false;
  }
  const seen = new Set<number>();
  for (const rev of value.revisions) {
    if (!isPlainObjectRecord(rev)) return false;
    const version = rev.version;
    if (
      typeof version !== "number" ||
      !Number.isInteger(version) ||
      version < 0 ||
      seen.has(version)
    ) {
      return false;
    }
    seen.add(version);
  }
  return true;
}

function splitTimelineForDisk(
  key: string,
  row: StoryTimeline
): CapturedTimelineBundle {
  const updatedAtMs = toDate(row.updatedAt).getTime();
  const rawItems = row.items;
  if (!isPlainObjectRecord(rawItems) || !("items" in rawItems)) {
    return {
      key,
      rowRef: row,
      id: row.id,
      version: row.version,
      itemsRef: row.items,
      updatedAtMs,
      corePayload: JSON.stringify(row),
      revisions: null,
      mediaVersions: null,
    };
  }

  let revisions: Map<number, PersistedTimelineRevisionEntry> | null = null;
  let mediaVersions: PersistedTimelineMediaVersionsEntry | null = null;
  let stripped = false;

  const rawHistory = rawItems.videoEditHistory;
  if (isSplittableVideoEditHistory(rawHistory)) {
    stripped = true;
    revisions = new Map();
    const cachedMap = persistedTimelineRevisions.get(key);
    for (const rev of rawHistory.revisions) {
      const savedAt = typeof rev.savedAt === "number" ? rev.savedAt : -1;
      const cached = cachedMap?.get(rev.version);
      if (cached && cached.ref === rev && cached.savedAt === savedAt) {
        revisions.set(rev.version, cached);
      } else {
        revisions.set(rev.version, {
          ref: rev,
          savedAt,
          payload: JSON.stringify(rev),
        });
      }
    }
  }

  const rawMedia = rawItems.videoMediaVersions;
  if (rawMedia !== undefined) {
    stripped = true;
    const cached = persistedTimelineMediaVersions.get(key);
    if (cached && cached.ref === rawMedia) {
      mediaVersions = cached;
    } else {
      mediaVersions = {
        ref: rawMedia,
        payload: JSON.stringify(rawMedia),
      };
    }
  }

  if (!stripped) {
    return {
      key,
      rowRef: row,
      id: row.id,
      version: row.version,
      itemsRef: row.items,
      updatedAtMs,
      corePayload: JSON.stringify(row),
      revisions: null,
      mediaVersions: null,
    };
  }

  const coreItems: Record<string, unknown> = {};
  for (const field of Object.keys(rawItems)) {
    if (field === "videoEditHistory" && revisions !== null) continue;
    if (field === "videoMediaVersions" && mediaVersions !== null) continue;
    coreItems[field] = rawItems[field];
  }
  const coreRow: StoryTimeline = { ...row, items: coreItems };
  return {
    key,
    rowRef: row,
    id: row.id,
    version: row.version,
    itemsRef: row.items,
    updatedAtMs,
    corePayload: JSON.stringify(coreRow),
    revisions,
    mediaVersions,
  };
}

function normalizeLoadedStoryTimeline(
  item: Partial<StoryTimeline>
): StoryTimeline {
  return {
    ...item,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  } as StoryTimeline;
}

function isTimelineSidecarDefaultTestBlocked(): boolean {
  return (
    isTestEnv() &&
    LOCAL_PERSIST_PATH === DEFAULT_LOCAL_PERSIST_PATH &&
    LOCAL_STORY_TIMELINES_DIR === DEFAULT_LOCAL_STORY_TIMELINES_DIR
  );
}

function enqueueTimelineSidecarWrite<T>(action: () => Promise<T>): Promise<T> {
  const previous = timelineSidecarWriteTail;
  const result = previous.catch(() => {}).then(action);
  timelineSidecarWriteTail = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

let testWriteBlockedWarned = false;

// vitest 会自动设 VITEST=true；NODE_ENV=test 兜底。运行时读，避免模块加载快照过期。
const isTestEnv = () =>
  Boolean(process.env.VITEST) || process.env.NODE_ENV === "test";

let memoryLoaded = false;

let memoryLoadPromise: Promise<void> | null = null;

let promptLineageLoaded = false;

let promptLineageLoadFallback:
  | Partial<PromptLineageLocalState>
  | null
  | undefined;

let editSnapshotsLoaded = false;

let editSnapshotsLoadFallback: Partial<EditSnapshot>[] | undefined;

export function toDate(value: unknown): Date {
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return now();
}

export function nextIdFromRows(rows: Array<{ id: number }>): number {
  return rows.reduce((max, row) => Math.max(max, row.id), 0) + 1;
}

function normalizeLoadedEditSnapshots(
  raw: Partial<EditSnapshot>[] | undefined
): EditSnapshot[] {
  return (raw ?? []).map(item => ({
    ...item,
    timestamp: toDate(item.timestamp),
  })) as EditSnapshot[];
}

function normalizeLoadedState(raw: Partial<MemoryState>) {
  memoryState.adminUserLabels = (raw.adminUserLabels ?? []).map(item => ({
    ...item, updatedAt: toDate(item.updatedAt),
  }));
  memoryState.users = (raw.users ?? []).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
    lastSignedIn: toDate(item.lastSignedIn),
  })) as User[];

  memoryState.accessSessions = (raw.accessSessions ?? []).map(item => ({
    ...item,
    startedAt: toDate(item.startedAt),
    lastSeenAt: toDate(item.lastSeenAt),
  })) as AccessSession[];

  memoryState.projects = (raw.projects ?? []).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as Project[];

  memoryState.references = (raw.references ?? []).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as Reference[];

  memoryState.accountMemorySpaces = (raw.accountMemorySpaces ?? []).map(item => ({
    ...item, createdAt: toDate(item.createdAt), updatedAt: toDate(item.updatedAt),
  }));
  memoryState.pendingMailboxCopies = raw.pendingMailboxCopies ?? [];
  memoryState.storyMailboxHandoffs = (raw.storyMailboxHandoffs ?? []).map(item => ({ ...item, createdAt: toDate(item.createdAt), expiresAt: toDate(item.expiresAt), confirmedAt: item.confirmedAt ? toDate(item.confirmedAt) : null }));
  memoryState.storyMailboxWechatBindings = (raw.storyMailboxWechatBindings ?? []).map(item => ({ ...item, createdAt: toDate(item.createdAt) }));
  memoryState.storyMailboxContacts = (raw.storyMailboxContacts ?? []).map(item => ({ ...item, removedAt: item.removedAt ? toDate(item.removedAt) : null }));
  memoryState.storyMailboxThreads = (raw.storyMailboxThreads ?? []).map(item => ({ ...item, createdAt: toDate(item.createdAt) }));
  memoryState.storyMailboxEntries = (raw.storyMailboxEntries ?? []).map(item => ({ ...item, createdAt: toDate(item.createdAt), readAt: item.readAt ? toDate(item.readAt) : null }));

  memoryState.feedbackPosts = (raw.feedbackPosts ?? []).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as FeedbackPost[];

  memoryState.memoryCards = (raw.memoryCards ?? []).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
  })) as MemoryCard[];
  memoryState.materialCaptures = (raw.materialCaptures ?? []).map(item => ({
    ...item, createdAt: toDate(item.createdAt), updatedAt: toDate(item.updatedAt),
  })) as MaterialCapture[];
  memoryState.materialCaptureTokens = (raw.materialCaptureTokens ?? []).map(item => ({
    ...item, createdAt: toDate(item.createdAt), expiresAt: toDate(item.expiresAt),
    revokedAt: item.revokedAt ? toDate(item.revokedAt) : null,
  })) as MaterialCaptureToken[];
  memoryState.downstreamRegenerationCandidates = (raw.downstreamRegenerationCandidates ?? []) as DownstreamRegenerationCandidateRow[];
  memoryState.shots = (raw.shots ?? []).map(item => ({
    ...item,
    // 存量镜头无 storyId → 显式置 null（而非 undefined），便于按 storyId 过滤（U1/U2）
    storyId: (item as { storyId?: number | null }).storyId ?? null,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as Shot[];

  memoryState.analysisResults = (raw.analysisResults ?? []).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as AnalysisResult[];

  memoryState.emotionAnalysisProfiles = (raw.emotionAnalysisProfiles ?? []).map(
    item => ({
      ...item,
      createdAt: toDate(item.createdAt),
      updatedAt: toDate(item.updatedAt),
    })
  ) as EmotionAnalysisProfile[];

  memoryState.emotionDailyLetters = (raw.emotionDailyLetters ?? []).map(
    item => ({
      ...item,
      userMessageSaidAt: item.userMessageSaidAt
        ? toDate(item.userMessageSaidAt)
        : null,
      userMessageEditedAt: item.userMessageEditedAt
        ? toDate(item.userMessageEditedAt)
        : null,
      createdAt: toDate(item.createdAt),
      updatedAt: toDate(item.updatedAt),
    })
  ) as EmotionDailyLetter[];

  memoryState.stories = (raw.stories ?? []).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as Story[];
  memoryState.artworkShares = (raw.artworkShares ?? []).map(item => ({
    ...item, createdAt: toDate(item.createdAt), revokedAt: item.revokedAt ? toDate(item.revokedAt) : null,
  })) as ArtworkShare[];
  memoryState.storyContextShares = (raw.storyContextShares ?? []).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
    revokedAt: item.revokedAt ? toDate(item.revokedAt) : null,
  })) as StoryContextShare[];
  memoryState.storyContextShareImports = (raw.storyContextShareImports ?? []) as StoryContextShareImport[];
  memoryState.storyChapters = (raw.storyChapters ?? []).map(item => ({ ...item, createdAt: toDate(item.createdAt), updatedAt: toDate(item.updatedAt) })) as StoryChapter[];
  memoryState.storyChapterVersions = (raw.storyChapterVersions ?? []).map(item => ({ ...item, createdAt: toDate(item.createdAt) })) as StoryChapterVersion[];
  memoryState.chapterExports = (raw.chapterExports ?? []).map(item => ({ ...item, createdAt: toDate(item.createdAt) })) as ChapterExport[];
  memoryState.chapterImports = (raw.chapterImports ?? []).map(item => ({ ...item, createdAt: toDate(item.createdAt) })) as ChapterImport[];
  memoryState.chapterReturnCandidates = (raw.chapterReturnCandidates ?? []).map(item => ({ ...item, createdAt: toDate(item.createdAt) })) as ChapterReturnCandidate[];
  memoryState.chapterPackages = (raw.chapterPackages ?? []).map(item => ({ ...item, createdAt: toDate(item.createdAt), expiresAt: toDate(item.expiresAt) })) as ChapterPackageRecord[];
  memoryState.chapterDeliveries = (raw.chapterDeliveries ?? []).map(item => ({ ...item, claimExpiresAt: item.claimExpiresAt ? toDate(item.claimExpiresAt) : null, readyAt: item.readyAt ? toDate(item.readyAt) : null, createdAt: toDate(item.createdAt), updatedAt: toDate(item.updatedAt), expiresAt: toDate(item.expiresAt) })) as ChapterDelivery[];
  memoryState.chapterDeliveryAssets = (raw.chapterDeliveryAssets ?? []).map(item => ({ ...item, uploadExpiresAt: item.uploadExpiresAt ? toDate(item.uploadExpiresAt) : null, uploadedAt: item.uploadedAt ? toDate(item.uploadedAt) : null, createdAt: toDate(item.createdAt) })) as ChapterDeliveryAsset[];
  memoryState.storySoundWorkspaces = (raw.storySoundWorkspaces ?? []).map(
    item => ({
      ...item,
      createdAt: toDate(item.createdAt),
      updatedAt: toDate(item.updatedAt),
    })
  ) as StorySoundWorkspaceRecord[];
  memoryState.storySoundPlanVersions = (raw.storySoundPlanVersions ?? []).map(
    item => ({ ...item, createdAt: toDate(item.createdAt) })
  ) as StorySoundPlanVersionRecord[];
  memoryState.storySoundRowOperations = (raw.storySoundRowOperations ?? []).map(
    item => ({
      ...item,
      tombstonedAt: item.tombstonedAt ? toDate(item.tombstonedAt) : null,
      createdAt: toDate(item.createdAt),
      updatedAt: toDate(item.updatedAt),
    })
  ) as StorySoundRowOperationRecord[];
  memoryState.storyVoiceProfiles = (raw.storyVoiceProfiles ?? []).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as StoryVoiceProfileRecord[];
  memoryState.storyVoiceActivationOperations = (
    raw.storyVoiceActivationOperations ?? []
  ).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as StoryVoiceActivationOperationRecord[];

  memoryState.editSnapshots = normalizeLoadedEditSnapshots(raw.editSnapshots);

  memoryState.semanticAnnotations = (raw.semanticAnnotations ?? []).map(
    item => ({
      ...item,
      timestamp: toDate(item.timestamp),
    })
  ) as SemanticAnnotation[];

  memoryState.generatedImages = (raw.generatedImages ?? []).map(item => ({
    ...item,
    shotIdentity:
      (item as { shotIdentity?: string | null }).shotIdentity ?? null,
    promptCompilationId:
      (item as { promptCompilationId?: number | null }).promptCompilationId ??
      null,
    createdAt: toDate(item.createdAt),
  })) as GeneratedImage[];
  memoryState.previewMaskedImageOperations = (
    raw.previewMaskedImageOperations ?? []
  ).map(item => ({
    ...item,
    quoteExpiresAt: toDate(item.quoteExpiresAt),
    leaseUntil: toDate(item.leaseUntil),
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as PreviewMaskedImageOperation[];
  memoryState.timelineFrameExtractionOperations = (
    raw.timelineFrameExtractionOperations ?? []
  ).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as TimelineFrameExtractionOperation[];

  memoryState.imageSignals = (raw.imageSignals ?? []).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
  })) as ImageSignal[];

  memoryState.videoTakes = (raw.videoTakes ?? []).map(item => ({
    ...item,
    promptCompilationId:
      (item as { promptCompilationId?: number | null }).promptCompilationId ??
      null,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as VideoTake[];

  memoryState.videoTakeRanges = (raw.videoTakeRanges ?? []).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as VideoTakeRange[];

  memoryState.videoTimelineSelections = (raw.videoTimelineSelections ?? []).map(
    item => ({
      ...item,
      createdAt: toDate(item.createdAt),
      updatedAt: toDate(item.updatedAt),
    })
  ) as VideoTimelineSelection[];
  memoryState.storyTimelines = (raw.storyTimelines ?? []).map(item =>
    normalizeLoadedStoryTimeline(item)
  );
  memoryState.storyAudioAssets = (raw.storyAudioAssets ?? []).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as StoryAudioAsset[];
  memoryState.storyAudioImportOperations = (
    raw.storyAudioImportOperations ?? []
  ).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as StoryAudioImportOperation[];
  memoryState.shotDerivationDrafts = (raw.shotDerivationDrafts ?? []).map(
    item => ({
      ...item,
      createdAt: toDate(item.createdAt),
      updatedAt: toDate(item.updatedAt),
    })
  ) as ShotDerivationDraft[];
  memoryState.storyOperations = (raw.storyOperations ?? []).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as StoryOperation[];
  memoryState.inviteCodes = (raw.inviteCodes ?? []).map(item => ({
    ...item,
    expiresAt: item.expiresAt ? toDate(item.expiresAt) : null,
    redeemedAt: item.redeemedAt ? toDate(item.redeemedAt) : null,
    createdAt: toDate(item.createdAt),
  })) as InviteCode[];
  memoryState.creditAccounts = (raw.creditAccounts ?? []).map(item => ({
    ...item,
    accessEnabledAt: item.accessEnabledAt ? toDate(item.accessEnabledAt) : null,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as CreditAccount[];
  memoryState.creditLedgerEntries = (raw.creditLedgerEntries ?? []).map(
    item => ({
      ...item,
      createdAt: toDate(item.createdAt),
    })
  ) as CreditLedgerEntry[];
  memoryState.creditHolds = (raw.creditHolds ?? []).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as CreditHold[];
  memoryState.billingOperations = (raw.billingOperations ?? []).map(item => ({
    ...item,
    quoteExpiresAt: item.quoteExpiresAt ? toDate(item.quoteExpiresAt) : null,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as BillingOperation[];
  memoryState.providerAttempts = (raw.providerAttempts ?? []).map(item => ({
    ...item,
    submittedAt: item.submittedAt ? toDate(item.submittedAt) : null,
    completedAt: item.completedAt ? toDate(item.completedAt) : null,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as ProviderAttempt[];
  memoryState.accountIdentities = (raw.accountIdentities ?? []).map(item => ({
    ...item,
    verifiedAt: item.verifiedAt ? toDate(item.verifiedAt) : null,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as AccountIdentity[];
  memoryState.accountCredentials = (raw.accountCredentials ?? []).map(item => ({
    ...item,
    createdAt: toDate(item.createdAt),
    updatedAt: toDate(item.updatedAt),
  })) as AccountCredential[];
  memoryState.phoneLoginChallenges = (raw.phoneLoginChallenges ?? []).map(item => ({
    ...item,
    expiresAt: toDate(item.expiresAt),
    sentAt: item.sentAt ? toDate(item.sentAt) : null,
    consumedAt: item.consumedAt ? toDate(item.consumedAt) : null,
  })) as PhoneLoginChallenge[];
  memoryState.accountVerificationChallenges = (
    raw.accountVerificationChallenges ?? []
  ).map(item => ({
    ...item,
    sentAt: toDate(item.sentAt),
    expiresAt: toDate(item.expiresAt),
    consumedAt: item.consumedAt ? toDate(item.consumedAt) : null,
    invalidatedAt: item.invalidatedAt ? toDate(item.invalidatedAt) : null,
    createdAt: toDate(item.createdAt),
  })) as AccountVerificationChallenge[];
  memoryState.devicePairingCodes = (raw.devicePairingCodes ?? []).map(item => ({
    ...item,
    expiresAt: toDate(item.expiresAt),
    consumedAt: item.consumedAt ? toDate(item.consumedAt) : null,
    invalidatedAt: item.invalidatedAt ? toDate(item.invalidatedAt) : null,
    createdAt: toDate(item.createdAt),
  })) as DevicePairingCode[];
  memoryState.accountRateLimits = (raw.accountRateLimits ?? []).map(item => ({
    ...item,
    windowStartedAt: toDate(item.windowStartedAt),
    blockedUntil: item.blockedUntil ? toDate(item.blockedUntil) : null,
    updatedAt: toDate(item.updatedAt),
  })) as AccountRateLimit[];
  memoryState.promptLineage = normalizePromptLineageLocalState(
    raw.promptLineage
  );
  memoryState.personalMemory = normalizePersonalMemoryLocalState(
    (raw as { personalMemory?: unknown }).personalMemory
  );

  memoryState.nextIds = Object.fromEntries(
    Object.entries(memoryIdCollections).map(([key, collection]) => [
      key,
      Math.max(
        raw.nextIds?.[key as keyof MemoryNextIds] ?? 0,
        nextIdFromRows(memoryState[collection])
      ),
    ])
  ) as MemoryNextIds;
}

async function loadLocalPromptLineageState(
  fallback: Partial<PromptLineageLocalState> | null | undefined
): Promise<PromptLineageLocalState> {
  try {
    const raw = await readFile(LOCAL_PROMPT_LINEAGE_PATH, "utf-8");
    return normalizePromptLineageLocalState(JSON.parse(raw));
  } catch (error) {
    const e = error as NodeJS.ErrnoException;
    if (e.code !== "ENOENT") {
      console.warn(
        `[LocalPersist] Failed to load ${LOCAL_PROMPT_LINEAGE_PATH}:`,
        error
      );
    }
    const normalized = normalizePromptLineageLocalState(fallback);
    if (e.code === "ENOENT") {
      await persistLocalPromptLineageStateToDisk(normalized).catch(error => {
        console.warn(
          `[LocalPersist] Failed to initialize ${LOCAL_PROMPT_LINEAGE_PATH}:`,
          error
        );
      });
    }
    return normalized;
  }
}

async function loadLocalEditSnapshots(
  fallback: Partial<EditSnapshot>[] | undefined
): Promise<EditSnapshot[]> {
  try {
    const raw = await readFile(LOCAL_EDIT_SNAPSHOTS_PATH, "utf-8");
    return normalizeLoadedEditSnapshots(JSON.parse(raw));
  } catch (error) {
    const e = error as NodeJS.ErrnoException;
    if (e.code !== "ENOENT") {
      console.warn(
        `[LocalPersist] Failed to load ${LOCAL_EDIT_SNAPSHOTS_PATH}:`,
        error
      );
    }
    const normalized = normalizeLoadedEditSnapshots(fallback);
    if (e.code === "ENOENT") {
      await persistLocalEditSnapshotsToDisk(normalized).catch(error => {
        console.warn(
          `[LocalPersist] Failed to initialize ${LOCAL_EDIT_SNAPSHOTS_PATH}:`,
          error
        );
      });
    }
    return normalized;
  }
}

export async function persistLocalPromptLineageStateToDisk(
  next: PromptLineageLocalState
) {
  if (
    isTestEnv() &&
    LOCAL_PERSIST_PATH === DEFAULT_LOCAL_PERSIST_PATH &&
    LOCAL_PROMPT_LINEAGE_PATH === DEFAULT_LOCAL_PROMPT_LINEAGE_PATH
  ) {
    return;
  }
  const dir = path.dirname(LOCAL_PROMPT_LINEAGE_PATH);
  await mkdir(dir, { recursive: true });
  const payload = JSON.stringify(
    normalizePromptLineageLocalState(next),
    null,
    2
  );
  const tmpPath = localTempPath(LOCAL_PROMPT_LINEAGE_PATH);
  await writeFile(tmpPath, payload, "utf-8");
  await rename(tmpPath, LOCAL_PROMPT_LINEAGE_PATH);
}

async function persistLocalEditSnapshotsToDisk(next: EditSnapshot[]) {
  if (
    isTestEnv() &&
    LOCAL_PERSIST_PATH === DEFAULT_LOCAL_PERSIST_PATH &&
    LOCAL_EDIT_SNAPSHOTS_PATH === DEFAULT_LOCAL_EDIT_SNAPSHOTS_PATH
  ) {
    return;
  }
  const dir = path.dirname(LOCAL_EDIT_SNAPSHOTS_PATH);
  await mkdir(dir, { recursive: true });
  // 紧凑序列化：这份文件曾到 24MB+，缩进只服务于人眼但每次写都要多付 ~1/3 的
  // 序列化时间和磁盘 IO。要看内容用 `jq .` 即可。
  const payload = JSON.stringify(normalizeLoadedEditSnapshots(next));
  if (payload === lastWrittenEditSnapshotsPayload) return;
  const tmpPath = localTempPath(LOCAL_EDIT_SNAPSHOTS_PATH);
  await writeFile(tmpPath, payload, "utf-8");
  await rename(tmpPath, LOCAL_EDIT_SNAPSHOTS_PATH);
  lastWrittenEditSnapshotsPayload = payload;
}

type LoadedTimelineSidecar = {
  key: string;
  row: StoryTimeline;
  corePayload: string;
  migratedTiered: boolean;
  revisions: Map<number, PersistedTimelineRevisionEntry> | null;
  mediaVersions: PersistedTimelineMediaVersionsEntry | null;
};

async function loadExternalTimelineRevisions(key: string): Promise<{
  entries: Array<{ version: number; parsed: Record<string, unknown>; payload: string }>;
}> {
  const revDir = timelineRevisionsDirFromKey(key);
  let names: string[];
  try {
    names = await readdir(revDir);
  } catch (error) {
    const e = error as NodeJS.ErrnoException;
    if (e.code !== "ENOENT") {
      console.warn(`[LocalPersist] Failed to read ${revDir}:`, error);
    }
    return { entries: [] };
  }
  const entries: Array<{
    version: number;
    parsed: Record<string, unknown>;
    payload: string;
  }> = [];
  for (const name of names) {
    const match = /^rev-(\d+)\.json$/.exec(name);
    if (!match) continue;
    const versionFromName = Number(match[1]);
    const fullPath = path.join(revDir, name);
    try {
      const payload = await readFile(fullPath, "utf-8");
      const parsed = JSON.parse(payload) as unknown;
      if (!isPlainObjectRecord(parsed)) continue;
      const version =
        typeof parsed.version === "number" &&
        Number.isInteger(parsed.version) &&
        parsed.version >= 0
          ? parsed.version
          : versionFromName;
      entries.push({ version, parsed, payload });
    } catch (error) {
      console.warn(`[LocalPersist] Failed to load ${fullPath}:`, error);
    }
  }
  entries.sort((a, b) => a.version - b.version);
  return { entries };
}

async function loadExternalTimelineMediaVersions(key: string): Promise<{
  parsed: unknown;
  payload: string;
} | null> {
  const mediaPath = timelineMediaVersionsPathFromKey(key);
  try {
    const payload = await readFile(mediaPath, "utf-8");
    return { parsed: JSON.parse(payload), payload };
  } catch (error) {
    const e = error as NodeJS.ErrnoException;
    if (e.code !== "ENOENT") {
      console.warn(`[LocalPersist] Failed to load ${mediaPath}:`, error);
    }
    return null;
  }
}

async function loadLocalStoryTimelineSidecars(): Promise<
  LoadedTimelineSidecar[]
> {
  let entries: string[];
  try {
    entries = await readdir(LOCAL_STORY_TIMELINES_DIR);
  } catch (error) {
    const e = error as NodeJS.ErrnoException;
    if (e.code !== "ENOENT") {
      console.warn(
        `[LocalPersist] Failed to read ${LOCAL_STORY_TIMELINES_DIR}:`,
        error
      );
    }
    return [];
  }
  const loaded: LoadedTimelineSidecar[] = [];
  for (const name of entries) {
    if (!name.startsWith("timeline-") || !name.endsWith(".json")) continue;
    const key = name.slice("timeline-".length, -".json".length);
    const fullPath = path.join(LOCAL_STORY_TIMELINES_DIR, name);
    try {
      const corePayload = await readFile(fullPath, "utf-8");
      const row = normalizeLoadedStoryTimeline(
        JSON.parse(corePayload) as Partial<StoryTimeline>
      );
      const hasInlineEnvelope =
        isPlainObjectRecord(row.items) && "items" in row.items;
      const inlineHistorySplittable =
        hasInlineEnvelope &&
        isSplittableVideoEditHistory(
          (row.items as Record<string, unknown>).videoEditHistory
        );
      const inlineMediaPresent =
        hasInlineEnvelope &&
        (row.items as Record<string, unknown>).videoMediaVersions !== undefined;
      const migratedTiered = !inlineHistorySplittable && !inlineMediaPresent;

      const [{ entries: extRevs }, extMedia] = await Promise.all([
        loadExternalTimelineRevisions(key),
        loadExternalTimelineMediaVersions(key),
      ]);

      let revisionsCache: Map<number, PersistedTimelineRevisionEntry> | null =
        null;
      let mediaCache: PersistedTimelineMediaVersionsEntry | null = null;

      if (extRevs.length > 0 || extMedia !== null) {
        const envelope: Record<string, unknown> = hasInlineEnvelope
          ? { ...(row.items as Record<string, unknown>) }
          : { items: row.items };

        if (extRevs.length > 0) {
          revisionsCache = new Map();
          const byVersion = new Map<number, Record<string, unknown>>();
          if (inlineHistorySplittable) {
            const inlineRevs = (
              envelope.videoEditHistory as {
                revisions: Array<Record<string, unknown> & { version: number }>;
              }
            ).revisions;
            for (const rev of inlineRevs) {
              byVersion.set(rev.version, rev);
            }
          }
          for (const ext of extRevs) {
            byVersion.set(ext.version, ext.parsed);
            revisionsCache.set(ext.version, {
              ref: ext.parsed,
              savedAt:
                typeof ext.parsed.savedAt === "number"
                  ? ext.parsed.savedAt
                  : -1,
              payload: ext.payload,
            });
          }
          const mergedRevs = Array.from(byVersion.entries())
            .sort(([a], [b]) => a - b)
            .map(([, rev]) => rev)
            .slice(-VIDEO_EDIT_HISTORY_LIMIT);
          envelope.videoEditHistory = {
            schemaVersion: 1,
            revisions: mergedRevs,
          };
        }

        if (extMedia !== null) {
          const inlineEntries =
            isPlainObjectRecord(envelope.videoMediaVersions) &&
            Array.isArray(envelope.videoMediaVersions.entries)
              ? envelope.videoMediaVersions.entries.length
              : -1;
          const extEntries =
            isPlainObjectRecord(extMedia.parsed) &&
            Array.isArray(extMedia.parsed.entries)
              ? extMedia.parsed.entries.length
              : -1;
          if (!inlineMediaPresent || extEntries >= inlineEntries) {
            envelope.videoMediaVersions = extMedia.parsed;
            mediaCache = {
              ref: extMedia.parsed,
              payload: extMedia.payload,
            };
          }
        }

        row.items = envelope;
      }

      loaded.push({
        key,
        row,
        corePayload,
        migratedTiered,
        revisions: revisionsCache,
        mediaVersions: mediaCache,
      });
    } catch (error) {
      console.warn(`[LocalPersist] Failed to load ${fullPath}:`, error);
    }
  }
  return loaded;
}

export async function ensureMemoryLoaded() {
  if (memoryLoaded) return;
  if (memoryLoadPromise) return memoryLoadPromise;

  memoryLoadPromise = (async () => {
    try {
      let parsed: Partial<MemoryState> = {};
      let loadedMain = false;
      try {
        const raw = await readFile(LOCAL_PERSIST_PATH, "utf-8");
        parsed = JSON.parse(raw) as Partial<MemoryState>;
        loadedMain = true;
      } catch (error) {
        const e = error as NodeJS.ErrnoException;
        if (e.code !== "ENOENT") {
          console.warn(
            `[LocalPersist] Failed to load ${LOCAL_PERSIST_PATH}:`,
            error
          );
        }
      }

      const sidecars = await loadLocalStoryTimelineSidecars();
      const legacyTimelines = (parsed.storyTimelines ?? []).map(item =>
        normalizeLoadedStoryTimeline(item)
      );
      const mergedByKey = new Map<
        string,
        { row: StoryTimeline; sidecar: LoadedTimelineSidecar | null }
      >();
      for (const row of legacyTimelines) {
        mergedByKey.set(timelineRowKey(row), { row, sidecar: null });
      }
      let sidecarLoadedCount = 0;
      for (const sidecar of sidecars) {
        const existing = mergedByKey.get(sidecar.key);
        const sidecarTime = toDate(sidecar.row.updatedAt).getTime();
        const existingTime = existing
          ? toDate(existing.row.updatedAt).getTime()
          : -Infinity;
        const sidecarVersion = sidecar.row.version ?? 0;
        const existingVersion = existing?.row.version ?? -1;
        const sidecarWins =
          !existing ||
          sidecarVersion > existingVersion ||
          (sidecarVersion === existingVersion && sidecarTime >= existingTime);
        if (sidecarWins) {
          mergedByKey.set(sidecar.key, {
            row: sidecar.row,
            sidecar,
          });
          sidecarLoadedCount += 1;
        }
      }

      const mergedTimelines = Array.from(mergedByKey.values()).map(
        entry => entry.row
      );
      parsed.storyTimelines = mergedTimelines;

      promptLineageLoadFallback = parsed.promptLineage;
      editSnapshotsLoadFallback = parsed.editSnapshots;
      parsed.promptLineage = createEmptyPromptLineageLocalState();
      parsed.editSnapshots = [];
      promptLineageLoaded = false;
      editSnapshotsLoaded = false;
      normalizeLoadedState(parsed);

      persistedTimelineSidecars.clear();
      persistedTimelineMediaVersions.clear();
      persistedTimelineRevisions.clear();
      for (const [key, entry] of mergedByKey.entries()) {
        if (!entry.sidecar) continue;
        persistedTimelineSidecars.set(key, {
          rowRef: entry.row,
          id: entry.row.id,
          version: entry.row.version,
          itemsRef: entry.row.items,
          updatedAtMs: toDate(entry.row.updatedAt).getTime(),
          payload: entry.sidecar.corePayload,
          migratedTiered: entry.sidecar.migratedTiered,
        });
        if (entry.sidecar.revisions) {
          persistedTimelineRevisions.set(key, entry.sidecar.revisions);
        }
        if (entry.sidecar.mediaVersions) {
          persistedTimelineMediaVersions.set(key, entry.sidecar.mediaVersions);
        }
      }
      memoryState.nextIds.storyTimeline = Math.max(
        memoryState.nextIds.storyTimeline,
        nextIdFromRows(memoryState.storyTimelines)
      );

      if (loadedMain) {
        console.log(`[LocalPersist] Loaded data from ${LOCAL_PERSIST_PATH}`);
      }
      if (sidecarLoadedCount > 0) {
        console.log(
          `[LocalPersist] Loaded ${sidecarLoadedCount} story timeline sidecar(s) from ${LOCAL_STORY_TIMELINES_DIR}`
        );
      }
    } finally {
      memoryLoaded = true;
      memoryLoadPromise = null;
    }
  })();

  return memoryLoadPromise;
}

export async function ensureLocalPromptLineageLoaded() {
  await ensureMemoryLoaded();
  if (promptLineageLoaded) return;
  memoryState.promptLineage = await loadLocalPromptLineageState(
    promptLineageLoadFallback
  );
  promptLineageLoadFallback = undefined;
  promptLineageLoaded = true;
}

export async function ensureLocalEditSnapshotsLoaded() {
  await ensureMemoryLoaded();
  if (editSnapshotsLoaded) return;
  memoryState.editSnapshots = await loadLocalEditSnapshots(
    editSnapshotsLoadFallback
  );
  editSnapshotsLoadFallback = undefined;
  editSnapshotsLoaded = true;
  memoryState.nextIds.editSnapshot = Math.max(
    memoryState.nextIds.editSnapshot,
    nextIdFromRows(memoryState.editSnapshots)
  );
}

// 写前备份：盘上已有文件时，按节流（≤1/分钟）或「体积骤减」拷一份到 backups/，
// 再修剪到最近 BACKUP_KEEP 份。任何失败都不影响主写入。
async function backupBeforeWrite(nextBytes: number): Promise<void> {
  if (isTestEnv()) return; // 测试不留备份，保持临时目录干净
  let existingBytes: number;
  try {
    existingBytes = (await stat(LOCAL_PERSIST_PATH)).size;
  } catch {
    // ENOENT = 还没有文件，无需备份；其它错误也别挡住主写入
    return;
  }
  const shrink =
    existingBytes > SHRINK_MIN_BYTES &&
    nextBytes < existingBytes * SHRINK_RATIO;
  const dueByTime = Date.now() - lastBackupAt > BACKUP_THROTTLE_MS;
  if (!shrink && !dueByTime) return;
  try {
    await mkdir(LOCAL_PERSIST_BACKUP_DIR, { recursive: true });
    const ts = new Date().toISOString().replace(/[:.]/g, "-");
    const name = `local-persist-${ts}${shrink ? "-SHRINK" : ""}.json`;
    const dest = path.join(LOCAL_PERSIST_BACKUP_DIR, name);
    await copyFile(LOCAL_PERSIST_PATH, dest, fsConstants.COPYFILE_FICLONE).catch(
      () => copyFile(LOCAL_PERSIST_PATH, dest)
    );
    lastBackupAt = Date.now();
    if (shrink) {
      console.warn(
        `[LocalPersist] ⚠️ 数据疑似骤减（${existingBytes}B → ${nextBytes}B），已先备份到 ${LOCAL_PERSIST_BACKUP_DIR}。若非你主动清空，去 backups/ 里找回。`
      );
    }
    // 修剪：文件名含 ISO 时间戳，字典序≈时间序，删掉最旧的、只留最近 BACKUP_KEEP 份。
    const files = (await readdir(LOCAL_PERSIST_BACKUP_DIR))
      .filter(f => f.startsWith("local-persist-") && f.endsWith(".json"))
      .sort();
    for (const stale of files.slice(
      0,
      Math.max(0, files.length - BACKUP_KEEP)
    )) {
      await unlink(path.join(LOCAL_PERSIST_BACKUP_DIR, stale)).catch(() => {});
    }
  } catch (error) {
    console.warn("[LocalPersist] 备份失败（不影响主写入）：", error);
  }
}

/**
 * 用途：标记本地 JSON 持久化写盘失败——磁盘/文件系统层面出了问题（目录不可写、
 *   磁盘满、rename 失败等），区别于 `StoryBodyRevisionConflictError` 这类"业务上
 *   合理的拒绝"。`cause` 保留原始 Node fs 错误，便于日志排查。
 * 调用入口：`persistCapturedMainPayload` / `writeTimelineSidecarAtomically` 在 mkdir/writeFile/rename 任一步失败时抛出。
 * 下游调用：经 `persistMemoryState` / `persistStoryTimeline` 传播给 db.ts 全部本地模式写函数的调用方
 *   （tRPC procedure 会把它转成一次 500，调用方应当当作基础设施故障处理并可重试）。
 */
export class LocalPersistenceWriteError extends Error {
  constructor(path: string, cause: unknown) {
    super(`Failed to persist local state to ${path}: ${String(cause)}`);
    this.name = "LocalPersistenceWriteError";
    this.cause = cause;
  }
}

async function writeTimelineSidecarAtomically(
  targetPath: string,
  payload: string
): Promise<void> {
  if (isTimelineSidecarDefaultTestBlocked()) return;
  const dir = path.dirname(targetPath);
  let tmpPathWritten: string | null = null;
  try {
    await mkdir(dir, { recursive: true });
    const tmpPath = localTempPath(targetPath);
    await writeFile(tmpPath, payload, "utf-8");
    tmpPathWritten = tmpPath;
    await rename(tmpPath, targetPath);
  } catch (error) {
    if (tmpPathWritten) {
      await unlink(tmpPathWritten).catch(() => {});
    }
    const wrapped = new LocalPersistenceWriteError(targetPath, error);
    console.error("[LocalPersist]", wrapped.message);
    throw wrapped;
  }
}

async function unlinkTimelineSidecarIfExists(targetPath: string): Promise<void> {
  if (isTimelineSidecarDefaultTestBlocked()) return;
  try {
    await unlink(targetPath);
  } catch (error) {
    const e = error as NodeJS.ErrnoException;
    if (e.code !== "ENOENT") {
      console.warn(`[LocalPersist] Failed to remove ${targetPath}:`, error);
    }
  }
}

async function removeTimelineBundleFiles(key: string): Promise<void> {
  await unlinkTimelineSidecarIfExists(timelineSidecarPathFromKey(key));
  await unlinkTimelineSidecarIfExists(timelineMediaVersionsPathFromKey(key));
  if (!isTimelineSidecarDefaultTestBlocked()) {
    await rm(timelineRevisionsDirFromKey(key), {
      recursive: true,
      force: true,
    }).catch(error => {
      console.warn(
        `[LocalPersist] Failed to remove ${timelineRevisionsDirFromKey(key)}:`,
        error
      );
    });
  }
  persistedTimelineSidecars.delete(key);
  persistedTimelineMediaVersions.delete(key);
  persistedTimelineRevisions.delete(key);
}

type BundleCleanupPlan = {
  key: string;
  removeAllRevisions: boolean;
  evictedVersions: number[];
  removeMediaVersions: boolean;
};

type BundleRollback = {
  key: string;
  previousCore: PersistedTimelineSidecarEntry | undefined;
  wroteCore: boolean;
  writtenRevs: Array<{
    version: number;
    previous: PersistedTimelineRevisionEntry | undefined;
  }>;
  writtenMedia: {
    previous: PersistedTimelineMediaVersionsEntry | undefined;
  } | null;
};

async function rollbackTimelineBundle(rollback: BundleRollback): Promise<void> {
  if (rollback.wroteCore) {
    const corePath = timelineSidecarPathFromKey(rollback.key);
    try {
      if (rollback.previousCore) {
        await writeTimelineSidecarAtomically(
          corePath,
          rollback.previousCore.payload
        );
        persistedTimelineSidecars.set(rollback.key, rollback.previousCore);
      } else {
        await unlinkTimelineSidecarIfExists(corePath);
        persistedTimelineSidecars.delete(rollback.key);
      }
    } catch (error) {
      console.warn(`[LocalPersist] Failed to roll back ${corePath}:`, error);
    }
  }

  if (rollback.writtenMedia) {
    const mediaPath = timelineMediaVersionsPathFromKey(rollback.key);
    try {
      if (rollback.writtenMedia.previous) {
        await writeTimelineSidecarAtomically(
          mediaPath,
          rollback.writtenMedia.previous.payload
        );
        persistedTimelineMediaVersions.set(
          rollback.key,
          rollback.writtenMedia.previous
        );
      } else {
        await unlinkTimelineSidecarIfExists(mediaPath);
        persistedTimelineMediaVersions.delete(rollback.key);
      }
    } catch (error) {
      console.warn(`[LocalPersist] Failed to roll back ${mediaPath}:`, error);
    }
  }

  for (let i = rollback.writtenRevs.length - 1; i >= 0; i -= 1) {
    const item = rollback.writtenRevs[i];
    const revPath = timelineRevisionPathFromKey(rollback.key, item.version);
    try {
      if (item.previous) {
        await writeTimelineSidecarAtomically(revPath, item.previous.payload);
        let map = persistedTimelineRevisions.get(rollback.key);
        if (!map) {
          map = new Map();
          persistedTimelineRevisions.set(rollback.key, map);
        }
        map.set(item.version, item.previous);
      } else {
        await unlinkTimelineSidecarIfExists(revPath);
        const map = persistedTimelineRevisions.get(rollback.key);
        if (map) {
          map.delete(item.version);
          if (map.size === 0) persistedTimelineRevisions.delete(rollback.key);
        }
      }
    } catch (error) {
      console.warn(`[LocalPersist] Failed to roll back ${revPath}:`, error);
    }
  }
}

async function applyBundleCleanup(plan: BundleCleanupPlan): Promise<void> {
  if (plan.removeAllRevisions) {
    if (!isTimelineSidecarDefaultTestBlocked()) {
      await rm(timelineRevisionsDirFromKey(plan.key), {
        recursive: true,
        force: true,
      }).catch(() => {});
    }
    persistedTimelineRevisions.delete(plan.key);
  } else if (plan.evictedVersions.length > 0) {
    const map = persistedTimelineRevisions.get(plan.key);
    for (const version of plan.evictedVersions) {
      await unlinkTimelineSidecarIfExists(
        timelineRevisionPathFromKey(plan.key, version)
      );
      map?.delete(version);
    }
    if (map && map.size === 0) persistedTimelineRevisions.delete(plan.key);
  }

  if (plan.removeMediaVersions) {
    await unlinkTimelineSidecarIfExists(
      timelineMediaVersionsPathFromKey(plan.key)
    );
    persistedTimelineMediaVersions.delete(plan.key);
  }
}

async function writeTimelineBundleAtomically(
  bundle: CapturedTimelineBundle
): Promise<{ rollback: BundleRollback; cleanup: BundleCleanupPlan } | null> {
  const previousCore = persistedTimelineSidecars.get(bundle.key);
  const previousMedia = persistedTimelineMediaVersions.get(bundle.key);
  const previousRevs = persistedTimelineRevisions.get(bundle.key);

  const dirtyRevs: Array<[number, PersistedTimelineRevisionEntry]> = [];
  if (bundle.revisions) {
    for (const [version, entry] of bundle.revisions.entries()) {
      if (previousRevs?.get(version)?.payload !== entry.payload) {
        dirtyRevs.push([version, entry]);
      }
    }
  }
  const mediaDirty =
    bundle.mediaVersions !== null &&
    previousMedia?.payload !== bundle.mediaVersions.payload;
  const coreDirty =
    !previousCore ||
    previousCore.payload !== bundle.corePayload ||
    !previousCore.migratedTiered;

  const evictedVersions: number[] = [];
  if (bundle.revisions && previousRevs) {
    for (const version of previousRevs.keys()) {
      if (!bundle.revisions.has(version)) evictedVersions.push(version);
    }
  }
  const removeAllRevisions =
    bundle.revisions === null &&
    previousRevs !== undefined &&
    previousRevs.size > 0;
  const removeMediaVersions =
    bundle.mediaVersions === null && previousMedia !== undefined;

  if (
    dirtyRevs.length === 0 &&
    !mediaDirty &&
    !coreDirty &&
    evictedVersions.length === 0 &&
    !removeAllRevisions &&
    !removeMediaVersions
  ) {
    return null;
  }

  const rollback: BundleRollback = {
    key: bundle.key,
    previousCore,
    wroteCore: false,
    writtenRevs: [],
    writtenMedia: null,
  };

  try {
    // 1. Write external tiers first so a crash never leaves core pointing to
    // missing revision/media-version files.
    for (const [version, entry] of dirtyRevs) {
      const prev = previousRevs?.get(version);
      await writeTimelineSidecarAtomically(
        timelineRevisionPathFromKey(bundle.key, version),
        entry.payload
      );
      let map = persistedTimelineRevisions.get(bundle.key);
      if (!map) {
        map = new Map();
        persistedTimelineRevisions.set(bundle.key, map);
      }
      map.set(version, entry);
      rollback.writtenRevs.push({ version, previous: prev });
    }

    if (mediaDirty && bundle.mediaVersions) {
      await writeTimelineSidecarAtomically(
        timelineMediaVersionsPathFromKey(bundle.key),
        bundle.mediaVersions.payload
      );
      persistedTimelineMediaVersions.set(bundle.key, bundle.mediaVersions);
      rollback.writtenMedia = { previous: previousMedia };
    }

    // 2. Atomically switch the hot core row last.
    if (coreDirty) {
      await writeTimelineSidecarAtomically(
        timelineSidecarPathFromKey(bundle.key),
        bundle.corePayload
      );
      persistedTimelineSidecars.set(bundle.key, {
        rowRef: bundle.rowRef,
        id: bundle.id,
        version: bundle.version,
        itemsRef: bundle.itemsRef,
        updatedAtMs: bundle.updatedAtMs,
        payload: bundle.corePayload,
        migratedTiered: true,
      });
      rollback.wroteCore = true;
    }
  } catch (error) {
    await rollbackTimelineBundle(rollback);
    throw error;
  }

  return {
    rollback,
    cleanup: {
      key: bundle.key,
      removeAllRevisions,
      evictedVersions,
      removeMediaVersions,
    },
  };
}

export async function persistStoryTimeline(
  storyId: number,
  userId: number,
  onFailure?: () => void
): Promise<void> {
  // Capture the target row and split only dirty tiers synchronously before
  // the first await so a later mutation can never hitchhike into this batch.
  const row =
    memoryState.storyTimelines.find(
      timeline => timeline.storyId === storyId && timeline.userId === userId
    ) ?? null;
  const key = `${storyId}-${userId}`;
  const bundle = row ? splitTimelineForDisk(key, row) : null;

  return enqueueTimelineSidecarWrite(async () => {
    try {
      if (bundle) {
        const result = await writeTimelineBundleAtomically(bundle);
        if (result) await applyBundleCleanup(result.cleanup);
      } else if (
        persistedTimelineSidecars.has(key) ||
        persistedTimelineMediaVersions.has(key) ||
        persistedTimelineRevisions.has(key)
      ) {
        await removeTimelineBundleFiles(key);
      }
    } catch (error) {
      onFailure?.();
      throw error;
    }
  });
}

export function captureMemoryStatePersistenceSnapshot(
  state: MemoryState = memoryState
): CapturedMemoryStateSnapshot {
  const {
    promptLineage: _promptLineage,
    editSnapshots: _editSnapshots,
    storyTimelines,
    ...mainState
  } = state;
  const mainPayload = JSON.stringify(mainState);
  const timelineKeys = new Set<string>();
  const dirtyTimelines: CapturedTimelineBundle[] = [];
  for (const row of storyTimelines) {
    const key = timelineRowKey(row);
    timelineKeys.add(key);
    const updatedAtMs = toDate(row.updatedAt).getTime();
    const cached = persistedTimelineSidecars.get(key);
    if (
      cached &&
      cached.rowRef === row &&
      cached.id === row.id &&
      cached.version === row.version &&
      cached.itemsRef === row.items &&
      cached.updatedAtMs === updatedAtMs
    ) {
      continue;
    }
    dirtyTimelines.push(splitTimelineForDisk(key, row));
  }
  return { mainPayload, timelineKeys, dirtyTimelines };
}

export async function persistCapturedStateSnapshot(
  snapshot: CapturedMemoryStateSnapshot
): Promise<void> {
  const rollbacks: BundleRollback[] = [];
  const cleanups: BundleCleanupPlan[] = [];
  if (snapshot.dirtyTimelines.length > 0) {
    await enqueueTimelineSidecarWrite(async () => {
      try {
        for (const bundle of snapshot.dirtyTimelines) {
          const result = await writeTimelineBundleAtomically(bundle);
          if (result) {
            rollbacks.push(result.rollback);
            cleanups.push(result.cleanup);
          }
        }
      } catch (error) {
        for (let i = rollbacks.length - 1; i >= 0; i -= 1) {
          await rollbackTimelineBundle(rollbacks[i]);
        }
        throw error;
      }
    });
  }

  try {
    await persistCapturedMainPayload(snapshot.mainPayload);
  } catch (error) {
    if (rollbacks.length > 0) {
      await enqueueTimelineSidecarWrite(async () => {
        for (let i = rollbacks.length - 1; i >= 0; i -= 1) {
          await rollbackTimelineBundle(rollbacks[i]);
        }
      });
    }
    throw error;
  }

  // Apply revision evictions and remove sidecars for deleted stories only
  // after main state commits durably.
  const staleKeys: string[] = [];
  for (const key of persistedTimelineSidecars.keys()) {
    if (!snapshot.timelineKeys.has(key)) staleKeys.push(key);
  }
  if (cleanups.length > 0 || staleKeys.length > 0) {
    await enqueueTimelineSidecarWrite(async () => {
      for (const cleanup of cleanups) {
        await applyBundleCleanup(cleanup);
      }
      for (const key of staleKeys) {
        if (snapshot.timelineKeys.has(key)) continue;
        await removeTimelineBundleFiles(key);
      }
    });
  }
}

type PendingWrite = {
  promise: Promise<void>;
  resolve: () => void;
  reject: (reason: unknown) => void;
  failureCleanups: Array<() => void>;
};

const createPendingWrite = (): PendingWrite => {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject, failureCleanups: [] };
};

/**
 * 用途：把「短时间内的多次写盘请求」合并成一次真正的磁盘写。
 *   文件模式下每次写盘都是「序列化整个 state + 原子替换」，几十到上百毫秒起步；
 *   而一次对话往往在同一瞬间触发十几次写。原来的串行队列会把它们排成十几次全量
 *   重写，接口延迟按队列长度线性累积——这正是"接外部 API 时很卡"的一部分成因。
 *
 * 正确性：调用方总是先把变更同步应用到内存态、再调用本函数，所以只要有一次
 *   **在本次调用之后才开始**的写盘成功，调用方的变更就一定落了盘。因此新请求只能
 *   合并进「下一批尚未开始的写」，绝不能搭正在跑的那次便车——后者可能在本次变更
 *   之前就已经序列化完了。合并只改变"写几次"，不改变"何时算落盘"。
 *
 * 失败语义与过去一致：某一批写盘失败，只有这一批的调用方拿到异常，不会卡死
 *   后面排队的写入。
 */
/** Pumps currently writing; graceful shutdown waits for them (see flushLocalPersistence). */
const activeWritePumps = new Set<Promise<void>>();

function createWriteCoalescer(
  write: () => Promise<void>
): (onFailureBeforeNextBatch?: () => void) => Promise<void> {
  let running = false;
  let pending: PendingWrite | null = null;

  async function pump(): Promise<void> {
    running = true;
    try {
      while (pending) {
        const batch = pending;
        pending = null;
        try {
          await write();
          batch.resolve();
        } catch (error) {
          for (const cleanup of batch.failureCleanups) cleanup();
          batch.reject(error);
        }
      }
    } finally {
      running = false;
    }
  }

  return function schedule(
    onFailureBeforeNextBatch?: () => void
  ): Promise<void> {
    pending ??= createPendingWrite();
    if (onFailureBeforeNextBatch)
      pending.failureCleanups.push(onFailureBeforeNextBatch);
    const joined = pending.promise;
    if (!running) {
      const pumping = pump();
      activeWritePumps.add(pumping);
      void pumping.finally(() => activeWritePumps.delete(pumping));
    }
    return joined;
  };
}

/**
 * 用途：把本次写盘请求接入合并器，并如实把这次写盘的成功/失败反馈给调用方——
 *   不再像过去那样吞掉磁盘错误、让调用方误以为已经落盘。同一瞬间涌进来的多次
 *   请求会合并成一次全量重写（见 createWriteCoalescer），每个调用方拿到的仍是
 *   "覆盖了自己这次变更"的 promise，失败与否互不影响。
 *   注意：本函数只保证"失败会向调用方抛出"，不保证"调用方已经应用到
 *   memoryState 的内存态变更会自动回滚"——那是每个调用方自己的责任。目前
 *   `updateStoryBodyIfRevision` 与 `updateStoryTimeline` 在失败时做了按字段回滚；其余
 *   本地模式写函数（User、Shot 等约 50+ 处）在磁盘失败后会正确抛出异常，但它们
 *   已经生效的内存态变更不会被撤销，且可能被后续任意一次成功的写盘操作顺带落
 *   盘（因为 persistCapturedStateSnapshot 每次都会持久化当前完整的 mainState）。
 *   这是已知的、有意收窄的范围，不是遗漏。
 * 调用入口：db.ts 内所有本地模式写函数（Story、User、Shot 等约 50+ 处）。
 * 下游调用：persistCapturedStateSnapshot。
 */
let localPersistenceWriteTail: Promise<void> = Promise.resolve();

export function enqueueLocalPersistenceWrite<T>(
  action: () => Promise<T>
): Promise<T> {
  const previous = localPersistenceWriteTail;
  const result = previous.catch(() => {}).then(action);
  localPersistenceWriteTail = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

/**
 * Resolve once every scheduled local JSON write (main state, edit snapshots,
 * story timeline sidecars) has landed or failed. Used by graceful shutdown so a
 * restart never leaves a half-written `.tmp` behind. Never rejects; callers
 * bound it with a timeout.
 */
export async function flushLocalPersistence(): Promise<void> {
  for (let round = 0; round < 20; round++) {
    const pumps = Array.from(activeWritePumps);
    const tail = localPersistenceWriteTail;
    const timelineTail = timelineSidecarWriteTail;
    await Promise.allSettled([...pumps, tail, timelineTail]);
    if (
      activeWritePumps.size === 0 &&
      tail === localPersistenceWriteTail &&
      timelineTail === timelineSidecarWriteTail
    ) {
      return;
    }
  }
}

export const persistMemoryState = createWriteCoalescer(() => {
  // Capture main-state JSON + dirty timeline sidecars synchronously at batch
  // creation without structuredClone-ing the entire memoryState.
  const snapshot = captureMemoryStatePersistenceSnapshot(memoryState);
  return enqueueLocalPersistenceWrite(() =>
    persistCapturedStateSnapshot(snapshot)
  );
});

async function persistCapturedMainPayload(payload: string) {
  if (isTestEnv() && LOCAL_PERSIST_PATH === DEFAULT_LOCAL_PERSIST_PATH) {
    if (!testWriteBlockedWarned) {
      console.warn(
        "[LocalPersist] 测试环境拒绝写入真文件（未设 LOCAL_PERSIST_PATH）。如需在测试里持久化，请在导入前设置该环境变量指向临时文件。"
      );
      testWriteBlockedWarned = true;
    }
    return;
  }
  if (payload === lastWrittenMainPayload) return;
  const nextBytes = Buffer.byteLength(payload, "utf-8");
  let tmpPathWritten: string | null = null;
  try {
    const dir = path.dirname(LOCAL_PERSIST_PATH);
    await mkdir(dir, { recursive: true });
    await backupBeforeWrite(nextBytes);
    const tmpPath = localTempPath(LOCAL_PERSIST_PATH);
    await writeFile(tmpPath, payload, "utf-8");
    tmpPathWritten = tmpPath;
    await rename(tmpPath, LOCAL_PERSIST_PATH);
    lastWrittenMainPayload = payload;
  } catch (error) {
    if (tmpPathWritten) {
      await unlink(tmpPathWritten).catch(() => {});
    }
    const wrapped = new LocalPersistenceWriteError(LOCAL_PERSIST_PATH, error);
    console.error("[LocalPersist]", wrapped.message);
    throw wrapped;
  }
}

let localAggregateMutationTail: Promise<void> = Promise.resolve();

let localAggregateMutationPending = 0;

let localBodyMutationCount = 0;

let localBodyMutationDrain: Promise<void> = Promise.resolve();

let resolveLocalBodyMutationDrain: (() => void) | null = null;

function beginLocalBodyMutation(): void {
  if (localBodyMutationCount === 0) {
    localBodyMutationDrain = new Promise<void>(resolve => {
      resolveLocalBodyMutationDrain = resolve;
    });
  }
  localBodyMutationCount += 1;
}

function endLocalBodyMutation(): void {
  localBodyMutationCount -= 1;
  if (localBodyMutationCount === 0) {
    resolveLocalBodyMutationDrain?.();
    resolveLocalBodyMutationDrain = null;
  }
}

export async function withLocalBodyMutation<T>(
  action: () => Promise<T>
): Promise<T> {
  while (localAggregateMutationPending > 0) {
    await localAggregateMutationTail.catch(() => {});
  }
  // No await may appear between the pending check and this registration:
  // aggregate writers mark themselves pending synchronously, so either this
  // body writer joins the current reader group or the aggregate waits for it.
  beginLocalBodyMutation();
  try {
    return await action();
  } finally {
    endLocalBodyMutation();
  }
}

export async function withLocalAggregateMutationLock<T>(
  action: () => Promise<T>
): Promise<T> {
  localAggregateMutationPending += 1;
  const previous = localAggregateMutationTail;
  let release!: () => void;
  const current = new Promise<void>(resolve => {
    release = resolve;
  });
  localAggregateMutationTail = previous.catch(() => {}).then(() => current);
  await previous.catch(() => {});
  await localBodyMutationDrain;
  try {
    return await action();
  } finally {
    localAggregateMutationPending -= 1;
    release();
  }
}

const localTimelineLock = createKeyedSerialLock<string>();

const localStoryLock = createKeyedSerialLock<string>();

export async function withLocalStoryLock<T>(
  storyId: number,
  userId: number,
  action: () => Promise<T>
): Promise<T> {
  const key = `${userId}:${storyId}`;
  return localStoryLock.run(key, action);
}

export async function withLocalTimelineLock<T>(
  storyId: number,
  userId: number,
  action: () => Promise<T>
): Promise<T> {
  const key = `${userId}:${storyId}`;
  return localTimelineLock.run(key, action);
}

/**
 * 编辑快照走独立文件、独立合并器：它是三份本地文件里最大的一份（曾涨到 24MB+），
 * 和主 state 分开合并，避免一次大快照写把主 state 的写也拖住。
 */
export const persistLocalEditSnapshots = createWriteCoalescer(() =>
  persistLocalEditSnapshotsToDisk(memoryState.editSnapshots)
);

// 防呆：强制连接用 utf8mb4。mysql2 默认连接字符集是 3 字节的 utf8，
// 中文存得下、但 emoji（4 字节）会乱码。已写了 charset 的连接串则原样保留。
function ensureUtf8mb4(databaseUrl: string): string {
  if (/[?&]charset=/i.test(databaseUrl)) return databaseUrl;
  return `${databaseUrl}${databaseUrl.includes("?") ? "&" : "?"}charset=utf8mb4`;
}

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb({ allowLocalFallback = true } = {}) {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!_db && databaseUrl) {
    try {
      _db = drizzle(ensureUtf8mb4(databaseUrl));
      if (!mysqlModeLogged) {
        console.log("[Database] 已连接 MySQL，故事走云端库");
        mysqlModeLogged = true;
      }
    } catch (error) {
      if (allowLocalFallback) console.warn("[Database] Failed to connect:", error);
      else console.warn("[Database] Registration storage initialization failed");
      _db = null;
    }
  }
  if (!_db && allowLocalFallback) {
    if (!localPersistModeLogged && !databaseUrl) {
      console.log("[Database] 未配置 DATABASE_URL，降级到本地持久化");
      localPersistModeLogged = true;
    }
    await ensureMemoryLoaded();
  }
  return _db;
}

export async function getLocalPromptLineageState(): Promise<PromptLineageLocalState | null> {
  const db = await getDb();
  if (db) return null;
  await ensureLocalPromptLineageLoaded();
  return structuredClone(memoryState.promptLineage);
}

/**
 * 单 Story 窄读：先按 storyId 从内存态筛出这个 Story 的切片，只 clone 这份
 * 切片，不碰其它 Story 的记录。提示词仓库整份可能有几 MB～十几 MB，读一个
 * Story 不该先把全库 structuredClone 一遍。
 *
 * 全局共享、不属于任何单个 Story 的三张艺术素材库表（artLibraries /
 * artLibraryVersions / artLibraryItems）以及只在写入路径用得到的
 * operationReceipts 不在这里展开——调用方（loadStoryPromptAggregate 的
 * getStoryAggregate）不读这几个字段，展开了也是白拷贝。nextIds 是全局自增
 * 计数器，读路径不需要按 Story 切；直接透传引用即可，反正 structuredClone
 * 只会拷贝这几个数字，成本可以忽略。
 */
export async function getLocalPromptLineageStateForStory(
  storyId: number
): Promise<PromptLineageLocalState | null> {
  const db = await getDb();
  if (db) return null;
  await ensureLocalPromptLineageLoaded();
  const full = memoryState.promptLineage;
  const byStory = <T extends { storyId: number }>(rows: T[]) =>
    rows.filter(row => row.storyId === storyId);
  const compilations = byStory(full.compilations);
  const compilationIds = new Set(compilations.map(row => row.id));
  return structuredClone({
    storyStates: byStory(full.storyStates),
    nodes: byStory(full.nodes),
    revisions: byStory(full.revisions),
    bindings: byStory(full.bindings),
    compilations,
    compilationInputs: full.compilationInputs.filter(row =>
      compilationIds.has(row.compilationId)
    ),
    compilationHeads: byStory(full.compilationHeads),
    conversations: byStory(full.conversations),
    turns: byStory(full.turns),
    messages: byStory(full.messages),
    messageReferences: byStory(full.messageReferences),
    artLibraries: [],
    artLibraryVersions: [],
    artLibraryItems: [],
    storyArtBindings: byStory(full.storyArtBindings),
    operationReceipts: byStory(full.operationReceipts),
    // 这是只读切片，不是写入路径：outbox 属于整份聚合、按 seq 排队，
    // 按 Story 切开没有意义，展开了也是白拷贝。写入走
    // createPersistentLocalPromptLineageStore 那条持有全量的路径。
    personalMemoryOutbox: [],
    nextPersonalMemoryOutboxSeq: full.nextPersonalMemoryOutboxSeq,
    nextIds: full.nextIds,
  });
}

/**
 * 更窄的单 Story 读：只要 compilationHeads（stableShotId + modality +
 * currentCompilationId 的当前指针），不展开 nodes/revisions/messages 等
 * 大字段。storyMaterials 的时间线投影只用这一张表拼 lookup，见
 * server/services/storyMaterials.ts 的 getStoryMaterialState。
 */
export async function getLocalPromptCompilationHeadsForStory(
  storyId: number
): Promise<PromptCompilationHead[]> {
  const db = await getDb();
  if (db) return [];
  await ensureLocalPromptLineageLoaded();
  return structuredClone(
    memoryState.promptLineage.compilationHeads.filter(
      head => head.storyId === storyId
    )
  );
}

export async function replaceLocalPromptLineageState(
  next: PromptLineageLocalState
): Promise<void> {
  const db = await getDb();
  if (db) {
    throw new Error("Local prompt lineage state is unavailable in MySQL mode");
  }
  memoryState.promptLineage = normalizePromptLineageLocalState(
    structuredClone(next)
  );
  promptLineageLoaded = true;
  promptLineageLoadFallback = undefined;
  await persistLocalPromptLineageStateToDisk(memoryState.promptLineage);
}

export const defaultProjectLocks = new Map<number, Promise<Project>>();

export const previewMaskedImageMemoryLock = createKeyedSerialLock<string>();

export const timelineFrameExtractionMemoryLock =
  createKeyedSerialLock<string>();

export function resetMemoryStateForTesting(): void {
  Object.assign(memoryState, createEmptyMemoryState());
  lastWrittenMainPayload = null;
  lastWrittenEditSnapshotsPayload = null;
  persistedTimelineSidecars.clear();
  persistedTimelineMediaVersions.clear();
  persistedTimelineRevisions.clear();
  lastBackupAt = 0;
  promptLineageLoaded = true;
  promptLineageLoadFallback = undefined;
  editSnapshotsLoaded = true;
  editSnapshotsLoadFallback = undefined;
  defaultProjectLocks.clear();
  timelineFrameExtractionMemoryLock.clear();
  previewMaskedImageMemoryLock.clear();
  transientState.memoryVideoTakeSubmissionClaimQueue = Promise.resolve();
  transientState.memoryInviteClaimQueue = Promise.resolve();
  transientState.memoryEmailOtps = [];
  transientState.nextMemoryEmailOtpId = 1;
  transientState.platformRegistrationChallenges = [];
  // Mark as loaded so subsequent calls don't reload stale data from disk.
  memoryLoaded = true;
  memoryLoadPromise = null;
}
