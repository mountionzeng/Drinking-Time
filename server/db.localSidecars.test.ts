import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createEmptyPromptLineageLocalState } from "../shared/promptLineage";

const previousPaths = {
  databaseUrl: process.env.DATABASE_URL,
  localPersist: process.env.LOCAL_PERSIST_PATH,
  promptLineage: process.env.LOCAL_PROMPT_LINEAGE_PATH,
  editSnapshots: process.env.LOCAL_EDIT_SNAPSHOTS_PATH,
  storyTimelines: process.env.LOCAL_STORY_TIMELINES_DIR,
};
const tempDir = await mkdtemp(path.join(os.tmpdir(), "dt-local-sidecars-"));
process.env.DATABASE_URL = "";
process.env.LOCAL_PERSIST_PATH = path.join(tempDir, "local-persist.json");
process.env.LOCAL_PROMPT_LINEAGE_PATH = path.join(
  tempDir,
  "prompt-lineage-local.json"
);
process.env.LOCAL_EDIT_SNAPSHOTS_PATH = path.join(
  tempDir,
  "edit-snapshots-local.json"
);
process.env.LOCAL_STORY_TIMELINES_DIR = path.join(
  tempDir,
  "story-timelines-local"
);

const db = await import("./db");

describe("local persistence sidecar files", () => {
  afterAll(async () => {
    const restore = (name: string, value: string | undefined) => {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    };
    restore("DATABASE_URL", previousPaths.databaseUrl);
    restore("LOCAL_PERSIST_PATH", previousPaths.localPersist);
    restore("LOCAL_PROMPT_LINEAGE_PATH", previousPaths.promptLineage);
    restore("LOCAL_EDIT_SNAPSHOTS_PATH", previousPaths.editSnapshots);
    restore("LOCAL_STORY_TIMELINES_DIR", previousPaths.storyTimelines);
    await rm(tempDir, { recursive: true, force: true });
  });

  it("keeps prompt lineage, edit snapshots, and story timelines out of the main story file", async () => {
    const { id: storyId } = await db.createStory({
      userId: 7,
      projectId: 3,
      title: "侧车测试故事",
      body: { cards: [], characters: [], shots: [] },
    });

    const lineage = createEmptyPromptLineageLocalState();
    lineage.storyStates.push({
      id: 1,
      storyId,
      userId: 7,
      version: 1,
      migrationStatus: "migrated",
      migratedAt: null,
      createdAt: "2026-07-07T00:00:00.000Z",
      updatedAt: "2026-07-07T00:00:00.000Z",
    });
    await db.replaceLocalPromptLineageState(lineage);
    await db.createEditSnapshot({
      projectId: 3,
      sessionId: "session-1",
      state: { title: "snapshot" },
      previousSnapshotId: null,
      diff: null,
    });
    await db.updateStory(storyId, 7, {
      body: { cards: [], characters: [], shots: [{ shotNo: 1 }] },
    });
    await db.updateStoryTimeline({
      storyId,
      userId: 7,
      expectedVersion: 0,
      items: [{ stableShotId: "shot-1" }],
    });

    const main = JSON.parse(
      await readFile(process.env.LOCAL_PERSIST_PATH!, "utf-8")
    );
    const sidecarLineage = JSON.parse(
      await readFile(process.env.LOCAL_PROMPT_LINEAGE_PATH!, "utf-8")
    );
    const sidecarSnapshots = JSON.parse(
      await readFile(process.env.LOCAL_EDIT_SNAPSHOTS_PATH!, "utf-8")
    );
    const sidecarTimeline = JSON.parse(
      await readFile(
        path.join(
          process.env.LOCAL_STORY_TIMELINES_DIR!,
          `timeline-${storyId}-7.json`
        ),
        "utf-8"
      )
    );

    expect(main.promptLineage).toBeUndefined();
    expect(main.editSnapshots).toBeUndefined();
    expect(main.storyTimelines).toBeUndefined();
    expect(main.stories).toHaveLength(1);
    expect(sidecarLineage.storyStates).toHaveLength(1);
    expect(sidecarSnapshots).toHaveLength(1);
    expect(sidecarTimeline).toMatchObject({
      storyId,
      userId: 7,
      version: 1,
      items: [{ stableShotId: "shot-1" }],
    });
  });

  it("writes only the target story timeline sidecar on updateStoryTimeline", async () => {
    const { id: storyId } = await db.createStory({
      userId: 7,
      projectId: 3,
      title: "独立写入测试",
      body: { cards: [], characters: [], shots: [] },
    });
    const mainBefore = await readFile(process.env.LOCAL_PERSIST_PATH!, "utf-8");

    await db.updateStoryTimeline({
      storyId,
      userId: 7,
      expectedVersion: 0,
      items: [{ stableShotId: "only-sidecar-v1" }],
    });
    await db.updateStoryTimeline({
      storyId,
      userId: 7,
      expectedVersion: 1,
      items: [{ stableShotId: "only-sidecar-v2" }],
    });

    const mainAfter = await readFile(process.env.LOCAL_PERSIST_PATH!, "utf-8");
    expect(mainAfter).toBe(mainBefore);
    const sidecar = JSON.parse(
      await readFile(
        path.join(
          process.env.LOCAL_STORY_TIMELINES_DIR!,
          `timeline-${storyId}-7.json`
        ),
        "utf-8"
      )
    );
    expect(sidecar).toMatchObject({
      storyId,
      userId: 7,
      version: 2,
      items: [{ stableShotId: "only-sidecar-v2" }],
    });
  });

  it("merges legacy embedded timelines with sidecars (newer version wins) and cleans up deleted story sidecars", async () => {
    const migrationDir = await mkdtemp(
      path.join(os.tmpdir(), "dt-timeline-migrate-")
    );
    const mainFile = path.join(migrationDir, "local-persist.json");
    const timelinesDir = path.join(migrationDir, "story-timelines-local");
    const saved = {
      localPersist: process.env.LOCAL_PERSIST_PATH,
      timelinesDir: process.env.LOCAL_STORY_TIMELINES_DIR,
    };
    try {
      const legacyDate = "2026-12-01T00:00:00.000Z";
      const newerDate = "2026-12-02T00:00:00.000Z";
      await writeFile(
        mainFile,
        JSON.stringify({
          stories: [
            {
              id: 501,
              userId: 9,
              title: "Legacy + Sidecar",
              body: { _revision: 1, shots: [] },
              createdAt: legacyDate,
              updatedAt: legacyDate,
            },
            {
              id: 502,
              userId: 9,
              title: "Legacy Only",
              body: { _revision: 1, shots: [] },
              createdAt: legacyDate,
              updatedAt: legacyDate,
            },
          ],
          storyTimelines: [
            {
              id: 10,
              storyId: 501,
              userId: 9,
              version: 2,
              items: { items: [{ stableShotId: "stale-legacy" }] },
              createdAt: legacyDate,
              updatedAt: legacyDate,
            },
            {
              id: 11,
              storyId: 502,
              userId: 9,
              version: 3,
              items: { items: [{ stableShotId: "legacy-only" }] },
              createdAt: legacyDate,
              updatedAt: legacyDate,
            },
          ],
          nextIds: { story: 503, storyTimeline: 12 },
        })
      );
      const { mkdir } = await import("node:fs/promises");
      await mkdir(timelinesDir, { recursive: true });
      await writeFile(
        path.join(timelinesDir, "timeline-501-9.json"),
        JSON.stringify({
          id: 10,
          storyId: 501,
          userId: 9,
          version: 5,
          items: { items: [{ stableShotId: "newer-sidecar" }] },
          createdAt: legacyDate,
          updatedAt: newerDate,
        })
      );

      vi.resetModules();
      process.env.LOCAL_PERSIST_PATH = mainFile;
      process.env.LOCAL_STORY_TIMELINES_DIR = timelinesDir;
      const reloaded = await import("./db");
      expect(await reloaded.getStoryTimeline(501, 9)).toMatchObject({
        version: 5,
        items: [{ stableShotId: "newer-sidecar" }],
      });
      expect(await reloaded.getStoryTimeline(502, 9)).toMatchObject({
        version: 3,
        items: [{ stableShotId: "legacy-only" }],
      });

      // Deleting story 501 flushes main state without storyTimelines, migrates
      // 502 to its own sidecar, and removes 501's sidecar file.
      await reloaded.deleteStory(501, 9);
      const mainAfter = JSON.parse(await readFile(mainFile, "utf-8"));
      expect(mainAfter.storyTimelines).toBeUndefined();
      const files = (await readdir(timelinesDir)).sort();
      expect(files).toEqual(["timeline-502-9.json"]);
      expect(JSON.parse(await readFile(path.join(timelinesDir, "timeline-502-9.json"), "utf-8"))).toMatchObject({
        storyId: 502,
        version: 3,
      });
    } finally {
      process.env.LOCAL_PERSIST_PATH = saved.localPersist;
      process.env.LOCAL_STORY_TIMELINES_DIR = saved.timelinesDir;
      vi.resetModules();
      await rm(migrationDir, { recursive: true, force: true });
    }
  });

  it("splits videoEditHistory per revision and videoMediaVersions into a dedicated sidecar without rewriting unchanged tiers", async () => {
    const { stat } = await import("node:fs/promises");
    const tieredDir = await mkdtemp(
      path.join(os.tmpdir(), "dt-timeline-tiered-")
    );
    const mainFile = path.join(tieredDir, "local-persist.json");
    const timelinesDir = path.join(tieredDir, "story-timelines-local");
    const saved = {
      localPersist: process.env.LOCAL_PERSIST_PATH,
      timelinesDir: process.env.LOCAL_STORY_TIMELINES_DIR,
    };
    try {
      vi.resetModules();
      process.env.LOCAL_PERSIST_PATH = mainFile;
      process.env.LOCAL_STORY_TIMELINES_DIR = timelinesDir;
      const store = await import("./db");
      const { id: storyId } = await store.createStory({
        userId: 11,
        projectId: 1,
        title: "分层历史侧车测试",
        body: { _revision: 1, shots: [{ stableShotId: "shot-a", dialogue: "原" }] },
      });

      const created = await store.updateStoryTimeline({
        storyId,
        userId: 11,
        expectedVersion: 0,
        items: [{ stableShotId: "shot-a", position: 0, durationFrames: 60 }],
        extensions: {
          subtitleTracks: [{ id: "sub-1", text: "第一句", startFrame: 0, durationFrames: 60 }],
          videoMediaVersions: {
            schemaVersion: 1,
            current: { subtitles: "mv-1" },
            entries: [
              {
                id: "mv-1",
                kind: "subtitles",
                planId: "plan-1",
                number: 1,
                createdAt: 1000,
                authorUserId: 11,
                intent: "测试字幕版本",
                value: { schemaVersion: 1, tracks: [] },
              },
            ],
          },
        },
        recordVideoRevision: true,
      });
      const key = `${storyId}-11`;
      const corePath = path.join(timelinesDir, `timeline-${key}.json`);
      const mediaPath = path.join(timelinesDir, `media-versions-${key}.json`);
      const revDir = path.join(timelinesDir, "revisions", key);

      const coreDisk = JSON.parse(await readFile(corePath, "utf-8"));
      expect(coreDisk.items.videoEditHistory).toBeUndefined();
      expect(coreDisk.items.videoMediaVersions).toBeUndefined();
      expect(coreDisk.items.subtitleTracks).toHaveLength(1);

      const mediaDiskBefore = await readFile(mediaPath, "utf-8");
      const mediaMtimeBefore = (await stat(mediaPath)).mtimeMs;
      const revFilesAfterV1 = (await readdir(revDir)).sort();
      expect(revFilesAfterV1).toEqual(["rev-0.json", "rev-1.json"]);
      const rev0MtimeBefore = (await stat(path.join(revDir, "rev-0.json"))).mtimeMs;

      // Visual-only recorded edits should NOT rewrite media-versions or older revisions
      await new Promise(resolve => setTimeout(resolve, 20));
      let version = created.version;
      for (let i = 0; i < 32; i += 1) {
        const next = await store.updateStoryTimeline({
          storyId,
          userId: 11,
          expectedVersion: version,
          items: [
            {
              stableShotId: "shot-a",
              position: 0,
              timelineStartFrame: i * 15,
              durationFrames: 60,
            },
          ],
          recordVideoRevision: true,
        });
        version = next.version;
      }

      expect((await stat(mediaPath)).mtimeMs).toBe(mediaMtimeBefore);
      expect(await readFile(mediaPath, "utf-8")).toBe(mediaDiskBefore);
      // Oldest revisions beyond limit=30 are evicted from disk
      const revFilesAfterCap = (await readdir(revDir)).sort();
      expect(revFilesAfterCap).toHaveLength(30);
      expect(revFilesAfterCap).not.toContain("rev-0.json");
      expect(revFilesAfterCap).not.toContain("rev-1.json");
      expect(revFilesAfterCap).toContain(`rev-${version}.json`);

      // Check unchanged revision mtime does not move on a subsequent edit
      const prevTail = path.join(revDir, `rev-${version}.json`);
      const prevTailMtime = (await stat(prevTail)).mtimeMs;
      await new Promise(resolve => setTimeout(resolve, 20));
      const finalTl = await store.updateStoryTimeline({
        storyId,
        userId: 11,
        expectedVersion: version,
        items: [
          {
            stableShotId: "shot-a",
            position: 0,
            timelineStartFrame: 999,
            durationFrames: 60,
          },
        ],
        recordVideoRevision: true,
      });
      expect((await stat(prevTail)).mtimeMs).toBe(prevTailMtime);
      expect((await stat(mediaPath)).mtimeMs).toBe(mediaMtimeBefore);
      expect(rev0MtimeBefore).toBeGreaterThan(0);

      // Full module reload rehydrates identical history + media versions
      vi.resetModules();
      process.env.LOCAL_PERSIST_PATH = mainFile;
      process.env.LOCAL_STORY_TIMELINES_DIR = timelinesDir;
      const reloaded = await import("./db");
      const hydrated = await reloaded.getStoryTimeline(storyId, 11);
      expect(hydrated?.version).toBe(finalTl.version);
      expect(
        (hydrated?.extensions?.videoEditHistory as { revisions: unknown[] })
          .revisions
      ).toHaveLength(30);
      expect(hydrated?.extensions?.videoMediaVersions).toEqual(
        finalTl.extensions?.videoMediaVersions
      );

      // Deleting the story removes core, media-versions, and revisions dir
      await reloaded.deleteStory(storyId, 11);
      await expect(readFile(corePath, "utf-8")).rejects.toMatchObject({
        code: "ENOENT",
      });
      await expect(readFile(mediaPath, "utf-8")).rejects.toMatchObject({
        code: "ENOENT",
      });
      await expect(readdir(revDir)).rejects.toMatchObject({
        code: "ENOENT",
      });
    } finally {
      process.env.LOCAL_PERSIST_PATH = saved.localPersist;
      process.env.LOCAL_STORY_TIMELINES_DIR = saved.timelinesDir;
      vi.resetModules();
      await rm(tieredDir, { recursive: true, force: true });
    }
  });

  it("loads a legacy inline timeline sidecar losslessly and migrates it on next edit", async () => {
    const legacyDir = await mkdtemp(
      path.join(os.tmpdir(), "dt-timeline-inline-mig-")
    );
    const mainFile = path.join(legacyDir, "local-persist.json");
    const timelinesDir = path.join(legacyDir, "story-timelines-local");
    const saved = {
      localPersist: process.env.LOCAL_PERSIST_PATH,
      timelinesDir: process.env.LOCAL_STORY_TIMELINES_DIR,
    };
    try {
      const { mkdir } = await import("node:fs/promises");
      await mkdir(timelinesDir, { recursive: true });
      const date = "2026-12-30T00:00:00.000Z";
      await writeFile(
        mainFile,
        JSON.stringify({
          stories: [
            {
              id: 777,
              userId: 5,
              title: "Legacy Inline History",
              body: { _revision: 1, shots: [{ stableShotId: "s1" }] },
              createdAt: date,
              updatedAt: date,
            },
          ],
          nextIds: { story: 778, storyTimeline: 20 },
        })
      );
      const inlinePath = path.join(timelinesDir, "timeline-777-5.json");
      await writeFile(
        inlinePath,
        JSON.stringify({
          id: 19,
          storyId: 777,
          userId: 5,
          version: 4,
          items: {
            items: [{ stableShotId: "s1", position: 0 }],
            videoEditHistory: {
              schemaVersion: 1,
              revisions: [
                {
                  version: 3,
                  savedAt: 1000,
                  shots: [{ stableShotId: "s1" }],
                  timeline: { items: [{ stableShotId: "s1", position: 0 }] },
                },
                {
                  version: 4,
                  savedAt: 2000,
                  shots: [{ stableShotId: "s1" }],
                  timeline: { items: [{ stableShotId: "s1", position: 0 }] },
                },
              ],
            },
            videoMediaVersions: {
              schemaVersion: 1,
              current: { subtitle: "mv-1" },
              entries: [{ id: "mv-1", kind: "subtitle", value: [] }],
            },
          },
          createdAt: date,
          updatedAt: date,
        })
      );
      const beforeBytes = Buffer.byteLength(await readFile(inlinePath, "utf-8"));

      vi.resetModules();
      process.env.LOCAL_PERSIST_PATH = mainFile;
      process.env.LOCAL_STORY_TIMELINES_DIR = timelinesDir;
      const reloaded = await import("./db");
      const loaded = await reloaded.getStoryTimeline(777, 5);
      expect(loaded?.version).toBe(4);
      expect(
        (loaded?.extensions?.videoEditHistory as { revisions: unknown[] })
          .revisions
      ).toHaveLength(2);

      // Next edit migrates inline history + media versions to tiered files
      await reloaded.updateStoryTimeline({
        storyId: 777,
        userId: 5,
        expectedVersion: 4,
        items: [{ stableShotId: "s1", position: 0, timelineStartFrame: 30 }],
      });

      const afterRaw = await readFile(inlinePath, "utf-8");
      const afterCore = JSON.parse(afterRaw);
      expect(Buffer.byteLength(afterRaw)).toBeLessThan(beforeBytes);
      expect(afterCore.items.videoEditHistory).toBeUndefined();
      expect(afterCore.items.videoMediaVersions).toBeUndefined();
      expect(
        (await readdir(path.join(timelinesDir, "revisions", "777-5"))).sort()
      ).toEqual(["rev-3.json", "rev-4.json"]);
      expect(
        JSON.parse(
          await readFile(
            path.join(timelinesDir, "media-versions-777-5.json"),
            "utf-8"
          )
        ).entries
      ).toHaveLength(1);
    } finally {
      process.env.LOCAL_PERSIST_PATH = saved.localPersist;
      process.env.LOCAL_STORY_TIMELINES_DIR = saved.timelinesDir;
      vi.resetModules();
      await rm(legacyDir, { recursive: true, force: true });
    }
  });
});
