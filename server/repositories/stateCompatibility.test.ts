import { readFile, readdir, writeFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";

// Persisted field names from the pre-refactor format, independent of the registry.
const legacyCollections = [
  ["user", "users"],
  ["accessSession", "accessSessions"],
  ["project", "projects"],
  ["reference", "references"],
  ["shot", "shots"],
  ["analysisResult", "analysisResults"],
  ["emotionAnalysisProfile", "emotionAnalysisProfiles"],
  ["emotionDailyLetter", "emotionDailyLetters"],
  ["story", "stories"],
  ["storySoundWorkspace", "storySoundWorkspaces"],
  ["storySoundPlanVersion", "storySoundPlanVersions"],
  ["storySoundRowOperation", "storySoundRowOperations"],
  ["storyVoiceProfile", "storyVoiceProfiles"],
  ["storyVoiceActivationOperation", "storyVoiceActivationOperations"],
  ["editSnapshot", "editSnapshots"],
  ["semanticAnnotation", "semanticAnnotations"],
  ["generatedImage", "generatedImages"],
  ["previewMaskedImageOperation", "previewMaskedImageOperations"],
  ["timelineFrameExtractionOperation", "timelineFrameExtractionOperations"],
  ["imageSignal", "imageSignals"],
  ["videoTake", "videoTakes"],
  ["videoTakeRange", "videoTakeRanges"],
  ["videoTimelineSelection", "videoTimelineSelections"],
  ["storyTimeline", "storyTimelines"],
  ["storyAudioAsset", "storyAudioAssets"],
  ["storyAudioImportOperation", "storyAudioImportOperations"],
  ["shotDerivationDraft", "shotDerivationDrafts"],
  ["storyOperation", "storyOperations"],
  ["inviteCode", "inviteCodes"],
  ["creditAccount", "creditAccounts"],
  ["creditLedgerEntry", "creditLedgerEntries"],
  ["creditHold", "creditHolds"],
  ["billingOperation", "billingOperations"],
  ["providerAttempt", "providerAttempts"],
  ["accountIdentity", "accountIdentities"],
  ["accountCredential", "accountCredentials"],
  ["accountVerificationChallenge", "accountVerificationChallenges"],
  ["devicePairingCode", "devicePairingCodes"],
  ["accountRateLimit", "accountRateLimits"],
  ["storyChapter", "storyChapters"],
  ["storyChapterVersion", "storyChapterVersions"],
  ["chapterReturnCandidate", "chapterReturnCandidates"],
  ["chapterDeliveryAsset", "chapterDeliveryAssets"],
] as const;

const persistPath = process.env.LOCAL_PERSIST_PATH!;
afterEach(() => vi.unstubAllEnvs());

describe("local state schema compatibility", () => {
  it("reloads mailbox removal, snapshots, baselines and read receipts", async () => {
    vi.resetModules();
    const file = persistPath + ".mailbox";
    vi.stubEnv("LOCAL_PERSIST_PATH", file);
    vi.stubEnv("DATABASE_URL", "");
    const date = "2026-11-13T10:00:00.123Z";
    const rows = {
      storyMailboxContacts: [{ ownerId: 8, peerId: 9, removedAt: date }],
      storyMailboxThreads: [{ id: "thread", senderId: 8, recipientId: 9, sourceStoryId: 7, copyStoryId: 10, sourceFingerprint: "source", copyFingerprint: "copy", requestHash: "request", createdAt: date }],
      storyMailboxEntries: [{ id: "entry", threadId: "thread", senderId: 8, recipientId: 9, kind: "sent", authorName: "作者", note: "来稿", title: "故事", sourceStoryId: 7, receivedStoryId: 10, snapshot: { chapters: [{ blocks: { body: "正文" } }] }, inventory: { chapters: 1 }, changes: [], createdAt: date, readAt: date }],
    };
    await writeFile(file, JSON.stringify(rows));
    let runtime = await import("./runtime");
    await runtime.ensureMemoryLoaded();
    expect(runtime.memoryState.storyMailboxContacts[0].removedAt).toEqual(new Date(date));
    expect(runtime.memoryState.storyMailboxThreads[0].createdAt).toEqual(new Date(date));
    expect(runtime.memoryState.storyMailboxEntries[0].readAt).toEqual(new Date(date));
    await runtime.persistMemoryState();
    expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject(rows);
    vi.resetModules();
    runtime = await import("./runtime");
    await runtime.ensureMemoryLoaded();
    expect(runtime.memoryState.storyMailboxEntries[0]).toMatchObject({ ...rows.storyMailboxEntries[0], createdAt: new Date(date), readAt: new Date(date) });
    expect(runtime.memoryState.storyMailboxThreads[0].copyFingerprint).toBe("copy");
  });
  it("reloads private WeChat receipts with expiry, binding and sharing generation intact", async () => {
    vi.resetModules();
    const file = persistPath + ".mailbox-native";
    vi.stubEnv("LOCAL_PERSIST_PATH", file);
    vi.stubEnv("DATABASE_URL", "");
    const date = "2026-11-13T10:00:00.123Z";
    const rows = {
      pendingMailboxCopies: [{subjectHash: "hashed", storyId: "story-received-test"}],
      storyMailboxWechatBindings: [{userId: 8, subject: "shiguang:test", createdAt: date}],
      storyMailboxHandoffs: [{id: "receipt", userId: 8, sourceStoryId: 7, codeHash: "code", requestHash: "request", recipientSubject: "shiguang:test", snapshot: {selection: {version: 1, keys: ["paragraph:7:a"]}}, shareHash: "generation", createdAt: date, expiresAt: date, confirmedAt: date}],
    };
    await writeFile(file, JSON.stringify(rows));
    const runtime = await import("./runtime");
    await runtime.ensureMemoryLoaded();
    expect(runtime.memoryState.storyMailboxWechatBindings[0].createdAt).toEqual(new Date(date));
    expect(runtime.memoryState.storyMailboxHandoffs[0]).toMatchObject({...rows.storyMailboxHandoffs[0], createdAt: new Date(date), expiresAt: new Date(date), confirmedAt: new Date(date)});
    await runtime.persistMemoryState();
    expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject(rows);
  });
  it("reloads administrator labels and their audit metadata", async () => {
    vi.resetModules();
    const file = persistPath + ".admin-labels";
    vi.stubEnv("LOCAL_PERSIST_PATH", file);
    vi.stubEnv("DATABASE_URL", "");
    const row = { userId: 8, category: "test", updatedBy: 1, updatedAt: "2026-10-21T12:00:00.000Z" };
    await writeFile(file, JSON.stringify({ adminUserLabels: [row] }));
    const runtime = await import("./runtime");
    await runtime.ensureMemoryLoaded();
    expect(runtime.memoryState.adminUserLabels).toEqual([{ ...row, updatedAt: new Date(row.updatedAt) }]);
    await runtime.persistMemoryState();
    expect(JSON.parse(await readFile(file, "utf8")).adminUserLabels).toEqual([row]);
  });
  it("reloads account bookshelf order, private people, and reading state", async () => {
    vi.resetModules();
    const file = persistPath + ".memory-space";
    vi.stubEnv("LOCAL_PERSIST_PATH", file);
    vi.stubEnv("DATABASE_URL", "");
    const row = { userId: 8, revision: 2, state: { schemaVersion: 1, initialized: true, shelves: [{ id: "shelf", name: "家人", storyIds: [9, 7] }], people: [], relationships: [], seenStories: { 7: "fingerprint" } }, createdAt: "2026-10-21T02:00:00.000Z", updatedAt: "2026-10-21T03:00:00.000Z" };
    await writeFile(file, JSON.stringify({ accountMemorySpaces: [row] }));
    const runtime = await import("./runtime");
    await runtime.ensureMemoryLoaded();
    expect(runtime.memoryState.accountMemorySpaces[0]).toEqual({ ...row, createdAt: new Date(row.createdAt), updatedAt: new Date(row.updatedAt) });
    await runtime.persistMemoryState();
    expect(JSON.parse(await readFile(file, "utf8")).accountMemorySpaces).toEqual([row]);
  });

  it("restores a trashed story after local persistence is reloaded", async () => {
    vi.resetModules();
    const file = persistPath + ".story-trash";
    vi.stubEnv("LOCAL_PERSIST_PATH", file);
    vi.stubEnv("DATABASE_URL", "");
    await writeFile(file, "{}");
    let runtime = await import("./runtime");
    await runtime.ensureMemoryLoaded();
    const testing = await import("./testing");
    testing.seedStoryForTesting({ id: 71, userId: 8, title: "可恢复的故事" });
    const memory = await import("./memorySpace");
    await memory.trashMemoryStory(8, 71);
    expect(JSON.parse(await readFile(file, "utf8")).accountMemorySpaces[0].state.trashedStories["71"]).toBeTypeOf("number");
    vi.resetModules();
    runtime = await import("./runtime");
    await runtime.ensureMemoryLoaded();
    const reloaded = await import("./memorySpace");
    expect((await reloaded.listTrashedMemoryStories(8)).map(story => story.id)).toEqual([71]);
    await reloaded.restoreMemoryStory(8, 71);
    expect((await reloaded.listMemorySpace(8)).books.map(story => story.id)).toEqual([71]);
  });

  it("reloads public feedback with dates, tags and reward recovery status intact", async () => {
    vi.resetModules();
    const file = persistPath + ".feedback";
    vi.stubEnv("LOCAL_PERSIST_PATH", file);
    vi.stubEnv("DATABASE_URL", "");
    const row = { id: "feedback-test", userId: 7, category: "bug", title: "Test feedback", content: "A test report", tags: ["mobile"], page: "/m", status: "adopting", reply: "Accepted", reviewedBy: 8, createdAt: "2026-10-20T10:00:00.000Z", updatedAt: "2026-10-20T11:00:00.000Z" };
    await writeFile(file, JSON.stringify({ feedbackPosts: [row] }));
    const runtime = await import("./runtime");
    await runtime.ensureMemoryLoaded();
    expect(runtime.memoryState.feedbackPosts).toEqual([{ ...row, createdAt: new Date(row.createdAt), updatedAt: new Date(row.updatedAt) }]);
    await runtime.persistMemoryState();
    expect(JSON.parse(await readFile(file, "utf8")).feedbackPosts).toEqual([row]);
  });
  it("reloads phone challenges with expiration, delivery and consumption state intact", async () => {
    vi.resetModules();
    const file = persistPath + ".phone-login";
    vi.stubEnv("LOCAL_PERSIST_PATH", file);
    vi.stubEnv("DATABASE_URL", "");
    const row = { phone: "+8613800000000", challengeId: "test-challenge", codeHash: "a".repeat(64),
      expiresAt: "2026-10-09T10:05:00.000Z", sentAt: "2026-10-09T10:00:00.000Z",
      consumedAt: "2026-10-09T10:01:00.000Z", attemptCount: 2 };
    await writeFile(file, JSON.stringify({ phoneLoginChallenges: [row] }));
    const runtime = await import("./runtime");
    await runtime.ensureMemoryLoaded();
    expect(runtime.memoryState.phoneLoginChallenges[0]).toEqual({ ...row, expiresAt: new Date(row.expiresAt), sentAt: new Date(row.sentAt), consumedAt: new Date(row.consumedAt) });
    await runtime.persistMemoryState();
    expect(JSON.parse(await readFile(file, "utf8")).phoneLoginChallenges).toEqual([row]);
  });
  it("reloads share snapshots, revocation dates and import receipts from disk", async () => {
    vi.resetModules();
    const file = persistPath + ".story-sharing";
    vi.stubEnv("LOCAL_PERSIST_PATH", file);
    vi.stubEnv("DATABASE_URL", "");
    const { createStoryContextSnapshot } = await import("../services/storyContextSnapshot");
    const snapshot = createStoryContextSnapshot({ title: "分享测试", logline: null, theme: null, arc: null, summary: null, body: {} }, { includeConversation: false });
    const share = { tokenHash: "a".repeat(64), storyId: 7, userId: 8, snapshot, createdAt: "2026-10-02T10:00:00.000Z", revokedAt: "2026-10-02T11:00:00.000Z" };
    const receipt = { tokenHash: share.tokenHash, userId: 9, storyId: 10 };
    await writeFile(file, JSON.stringify({ storyContextShares: [share], storyContextShareImports: [receipt] }));
    const runtime = await import("./runtime");
    await runtime.ensureMemoryLoaded();
    expect(runtime.memoryState.storyContextShares).toEqual([{ ...share, createdAt: new Date(share.createdAt), revokedAt: new Date(share.revokedAt) }]);
    expect(runtime.memoryState.storyContextShareImports).toEqual([receipt]);
    await runtime.persistMemoryState();
    const saved = JSON.parse(await readFile(file, "utf8"));
    expect(saved.storyContextShares).toEqual([share]);
    expect(saved.storyContextShareImports).toEqual([receipt]);
  });

  it.each(["missing", "stale", "ahead"] as const)(
    "loads every legacy collection with %s counters without reusing IDs",
    async mode => {
      vi.resetModules();
      const file = persistPath + "." + mode;
      vi.stubEnv("LOCAL_PERSIST_PATH", file);
      vi.stubEnv("DATABASE_URL", "");
      const runtime = await import("./runtime");
      const stateReference = runtime.memoryState;
      const pristine = structuredClone(runtime.memoryState);
      const date = "2026-09-17T10:00:00.000Z";
      const rows = Object.fromEntries(legacyCollections.map(([, collection], index) => [
        collection,
        [{ id: 100 + index * 10, userId: 7, createdAt: date, updatedAt: date, timestamp: date,
          body: { marker: collection, cards: [], shots: [], characters: [] } }],
      ]));
      const counters = Object.fromEntries(legacyCollections.map(([key], index) => [
        key, mode === "ahead" ? 500 + index * 10 : 1,
      ]));
      await writeFile(file, JSON.stringify({
        ...rows, ...(mode === "missing" ? {} : { nextIds: counters }),
      }));

      await runtime.ensureMemoryLoaded();
      // Edit history is loaded lazily from its sidecar or the legacy fallback.
      await runtime.ensureLocalEditSnapshotsLoaded();
      await runtime.ensureLocalPromptLineageLoaded();
      expect(Object.keys(runtime.memoryState.nextIds).sort()).toEqual(
        legacyCollections.map(([key]) => key).sort()
      );
      expect(Object.keys(runtime.memoryState).filter(key =>
        Array.isArray(runtime.memoryState[key as keyof typeof runtime.memoryState])
      ).sort()).toEqual([...legacyCollections.map(([, collection]) => collection), "storyContextShares", "storyContextShareImports", "phoneLoginChallenges", "memoryCards", "downstreamRegenerationCandidates", "artworkShares", "feedbackPosts", "accountMemorySpaces", "adminUserLabels", "chapterExports", "chapterImports", "chapterPackages", "chapterDeliveries", "materialCaptures", "materialCaptureTokens", "storyMailboxContacts", "storyMailboxThreads", "storyMailboxEntries", "pendingMailboxCopies", "storyMailboxHandoffs", "storyMailboxWechatBindings"].sort());

      for (const [index, [key, collection]] of legacyCollections.entries()) {
        expect(JSON.parse(JSON.stringify(runtime.memoryState[collection]))).toMatchObject(rows[collection]);
        const next = mode === "ahead" ? 500 + index * 10 : 101 + index * 10;
        expect(runtime.nextMemoryId(key)).toBe(next);
        expect(runtime.nextMemoryId(key)).toBe(next + 1);
      }
      await runtime.persistMemoryState();
      const saved = JSON.parse(await readFile(file, "utf8"));
      expect(saved.nextIds).toEqual(runtime.memoryState.nextIds);
      for (const [, collection] of legacyCollections) {
        if (collection === "editSnapshots" || collection === "storyTimelines") continue;
        expect(saved[collection]).toMatchObject(rows[collection]);
      }
      expect(saved.storyTimelines).toBeUndefined();
      const timelineFiles = (await readdir(file + ".story-timelines")).filter(
        name => name.startsWith("timeline-") && name.endsWith(".json")
      );
      expect(timelineFiles).toHaveLength(rows.storyTimelines.length);
      const savedTimelines = await Promise.all(
        timelineFiles.map(async name =>
          JSON.parse(
            await readFile(`${file}.story-timelines/${name}`, "utf8")
          )
        )
      );
      expect(savedTimelines).toMatchObject(rows.storyTimelines);
      const snapshots = JSON.parse(await readFile(file + ".edit-snapshots.json", "utf8"));
      expect(snapshots).toMatchObject(rows.editSnapshots);

      runtime.resetMemoryStateForTesting();
      expect(runtime.memoryState).toBe(stateReference);
      expect(runtime.memoryState).toEqual(pristine);
      const firstReset = { ...runtime.memoryState };
      runtime.resetMemoryStateForTesting();
      for (const key of Object.keys(firstReset) as Array<keyof typeof firstReset>) {
        expect(runtime.memoryState[key]).not.toBe(firstReset[key]);
      }
    }
  );
});
