import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_TIMELINE_TRANSFORM,
  type StoryTimelineItem,
} from "@shared/storyMaterial";
import {
  activateTimelineUndoSession,
  clearTimelineUndoForTesting,
  clearTimelineUndoForStory,
  executeTimelineUndo,
  hasTimelineUndo,
  markPersistedUndoResult,
  nextPersistedUndoVersion,
  recordInsertedStoryShotUndo,
  recordPersistedRevisionUndo,
  recordTimelineCommandUndo,
  recordTimelineUndoSnapshot,
  registerTimelineUndoExecutor,
  runPersistedRevisionUndo,
  shouldHandleCreationEditorUndoShortcut,
  subscribeTimelineUndo,
  syncPersistedUndoHistory,
  takeCreationEditorUndoEntry,
  takeTimelineUndoSnapshot,
  trackCreationEditorOperation,
  waitForCreationEditorOperations,
} from "./timelineUndoStore";

function timeline(durationMs: number): StoryTimelineItem[] {
  return [
    {
      stableShotId: "shot-a",
      included: true,
      position: 0,
      plannedDurationMs: durationMs,
      transform: { ...DEFAULT_TIMELINE_TRANSFORM },
    },
  ];
}

beforeEach(clearTimelineUndoForTesting);

describe("timelineUndoStore", () => {
  // U1: the client-side snapshot is visual-only. Subtitle/audio undo lives in
  // the server journal, never here — a round trip must not invent or carry a
  // non-visual slice.
  it("round-trips a timeline snapshot with only visual keys", () => {
    activateTimelineUndoSession(3, "tab-a");
    recordTimelineUndoSnapshot(3, timeline(1_000), {
      visualLayerState: { count: 2, hidden: [1] },
      overlays: [
        {
          id: "overlay-a",
          transform: { ...DEFAULT_TIMELINE_TRANSFORM },
        } as never,
      ],
    });

    const entry = takeCreationEditorUndoEntry(3);
    expect(entry?.kind).toBe("timeline");
    expect(Object.keys(entry ?? {}).sort()).toEqual([
      "items",
      "kind",
      "overlays",
      "visualLayerState",
    ]);
  });

  it("keeps the concrete server receipt on a command undo entry", () => {
    activateTimelineUndoSession(7, "tab-a");
    recordTimelineCommandUndo(7, {
      editorSessionEpoch: "tab-a",
      operationId: "paste-a",
      storyId: 7,
      beforeTimelineVersion: 3,
      afterTimelineVersion: 4,
      status: "available",
      order: 9,
    });

    expect(takeCreationEditorUndoEntry(7)).toEqual({
      kind: "timeline-command",
      domain: "visual",
      receipt: {
        editorSessionEpoch: "tab-a",
        operationId: "paste-a",
        storyId: 7,
        beforeTimelineVersion: 3,
        afterTimelineVersion: 4,
        status: "available",
        order: 9,
      },
    });
  });

  it("tags a media command undo entry so Cmd+Z can route it to the media journal", () => {
    activateTimelineUndoSession(8, "tab-a");
    recordTimelineCommandUndo(
      8,
      {
        editorSessionEpoch: "tab-a",
        operationId: "subtitle-edit",
        storyId: 8,
        beforeTimelineVersion: 1,
        afterTimelineVersion: 2,
        status: "available",
        order: 1,
      },
      "media"
    );
    expect(takeCreationEditorUndoEntry(8)).toMatchObject({
      kind: "timeline-command",
      domain: "media",
      receipt: { operationId: "subtitle-edit" },
    });
  });

  it("deduplicates receipt replay and ignores consumed receipts", () => {
    activateTimelineUndoSession(7, "tab-a");
    const receipt = {
      editorSessionEpoch: "tab-a",
      operationId: "paste-a",
      storyId: 7,
      beforeTimelineVersion: 3,
      afterTimelineVersion: 4,
      status: "available" as const,
      order: 9,
    };
    recordTimelineCommandUndo(7, receipt);
    recordTimelineCommandUndo(7, receipt);
    recordTimelineCommandUndo(7, {
      ...receipt,
      operationId: "old",
      status: "consumed",
    });

    expect(takeCreationEditorUndoEntry(7)).toMatchObject({ receipt });
    expect(takeCreationEditorUndoEntry(7)).toBeNull();
  });

  it("does not revive an old epoch receipt after switching away and back", () => {
    activateTimelineUndoSession(7, "epoch-a-1");
    activateTimelineUndoSession(8, "epoch-b");
    activateTimelineUndoSession(7, "epoch-a-2");
    recordTimelineCommandUndo(7, {
      editorSessionEpoch: "epoch-a-1",
      operationId: "late",
      storyId: 7,
      beforeTimelineVersion: 1,
      afterTimelineVersion: 2,
      status: "available",
      order: 1,
    });
    expect(takeCreationEditorUndoEntry(7)).toBeNull();
    recordTimelineCommandUndo(7, {
      editorSessionEpoch: "epoch-a-2",
      operationId: "current",
      storyId: 7,
      beforeTimelineVersion: 2,
      afterTimelineVersion: 3,
      status: "available",
      order: 2,
    });
    expect(takeCreationEditorUndoEntry(7)).toMatchObject({
      receipt: { operationId: "current" },
    });
  });

  it("clears only the Story whose committed editor session changed", () => {
    recordTimelineUndoSnapshot(7, timeline(1_000));
    recordTimelineUndoSnapshot(8, timeline(2_000));
    clearTimelineUndoForStory(7);
    expect(takeCreationEditorUndoEntry(7)).toBeNull();
    expect(takeCreationEditorUndoEntry(8)).toMatchObject({ kind: "timeline" });
  });
  it("returns snapshots in reverse operation order", () => {
    recordTimelineUndoSnapshot(7, timeline(1_000));
    recordTimelineUndoSnapshot(7, timeline(2_000));

    expect(takeTimelineUndoSnapshot(7)?.[0].plannedDurationMs).toBe(2_000);
    expect(takeTimelineUndoSnapshot(7)?.[0].plannedDurationMs).toBe(1_000);
    expect(takeTimelineUndoSnapshot(7)).toBeNull();
  });

  it("clones nested edits so later mutations cannot corrupt undo", () => {
    const source = timeline(1_000);
    recordTimelineUndoSnapshot(7, source);
    source[0].transform.rotationDeg = 180;

    expect(takeTimelineUndoSnapshot(7)?.[0].transform.rotationDeg).toBe(0);
  });

  it("clones per-image text layers so undo restores the exact saved typography", () => {
    const source = timeline(1_000);
    source[0].imageTextOverlays = {
      "42": {
        text: "午饭刚吃到一半",
        typography: {
          layoutVersion: 1,
          fontId: "noto-serif-sc",
          alignment: "center",
          fontSize: 48,
          letterSpacing: 0,
          lineSpacing: 1.3,
          contrast: {
            textColor: "#ffffff",
            outlineColor: "#000000",
            outlineWidth: 1.5,
            backdropColor: null,
          },
          kind: "region",
          shape: "rectangle",
          direction: "horizontal",
          region: { x: 0.1, y: 0.7, width: 0.8, height: 0.2 },
        },
      },
    };
    recordTimelineUndoSnapshot(7, source);
    source[0].imageTextOverlays["42"].text = "被后续操作改坏";

    expect(
      takeTimelineUndoSnapshot(7)?.[0].imageTextOverlays?.["42"].text
    ).toBe("午饭刚吃到一半");
  });

  it("clones anchors so later marker edits cannot corrupt undo", () => {
    const source = timeline(1_000);
    source[0].anchors = [
      {
        id: "anchor-1",
        timelineFrame: 3,
        sourceType: "image",
        sourceId: "image-1",
        sourceTimeSec: null,
      },
    ];
    recordTimelineUndoSnapshot(7, source);
    source[0].anchors![0].timelineFrame = 30;

    expect(takeTimelineUndoSnapshot(7)?.[0].anchors?.[0].timelineFrame).toBe(3);
  });

  it("clones extracted-image and overlay transforms across the undo boundary", () => {
    const source = timeline(1_000);
    source[0].imageClips = [
      {
        id: "still-1",
        imageId: 1,
        imageUrl: "/1.png",
        label: "抽帧",
        offsetFrames: 0,
        durationFrames: 1,
        visualLayer: 1,
        transform: { ...DEFAULT_TIMELINE_TRANSFORM },
      },
    ];
    const overlayTransform = { ...DEFAULT_TIMELINE_TRANSFORM };
    recordTimelineUndoSnapshot(7, source, {
      overlays: [
        {
          id: "overlay-1",
          kind: "generated-video",
          takeId: 9,
          sourceStableShotId: "shot-a",
          videoUrl: "/9.mp4",
          startFrame: 0,
          targetEndFrame: 30,
          mediaEndFrame: 30,
          endFrame: 30,
          stackOrder: 1,
          visualLayer: 1,
          leftImageId: 1,
          rightImageId: 2,
          transform: overlayTransform,
        },
      ],
    });
    source[0].imageClips[0].transform!.panX = 0.75;
    overlayTransform.panY = -0.5;

    const entry = takeCreationEditorUndoEntry(7);
    expect(entry?.kind).toBe("timeline");
    if (entry?.kind !== "timeline") return;
    expect(entry.items[0].imageClips?.[0].transform?.panX).toBe(0);
    expect(entry.overlays?.[0].transform.panY).toBe(0);
  });

  it("lets chat call the same registered undo executor as the editor", async () => {
    const unregister = registerTimelineUndoExecutor(7, async () => true);

    await expect(executeTimelineUndo(7)).resolves.toBe("undone");
    unregister();
    await expect(executeTimelineUndo(7)).resolves.toBe("unavailable");
  });

  it("reports an empty history without pretending an edit was reverted", async () => {
    registerTimelineUndoExecutor(7, async () => false);

    await expect(executeTimelineUndo(7)).resolves.toBe("empty");
  });

  it("waits for an in-flight edit to finish recording its undo entry", async () => {
    let finish!: () => void;
    const operation = new Promise<void>(resolve => {
      finish = resolve;
    }).then(() => recordTimelineUndoSnapshot(7, timeline(1_000)));
    trackCreationEditorOperation(7, operation);

    let waitFinished = false;
    const waiting = waitForCreationEditorOperations(7).then(() => {
      waitFinished = true;
    });
    await Promise.resolve();
    expect(waitFinished).toBe(false);

    finish();
    await waiting;
    expect(takeCreationEditorUndoEntry(7)).toMatchObject({
      kind: "timeline",
      items: [{ plannedDurationMs: 1_000 }],
    });
  });

  it("records external placement as one inserted-shot undo step", () => {
    recordInsertedStoryShotUndo(7, "shot-external");

    expect(takeCreationEditorUndoEntry(7)).toEqual({
      kind: "inserted-story-shot",
      insertedStableShotId: "shot-external",
    });
    expect(takeCreationEditorUndoEntry(7)).toBeNull();
  });

  it("recognizes Ctrl+Z and Cmd+Z without stealing editable-field undo", () => {
    const base = {
      key: "z",
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      defaultPrevented: false,
      targetIsEditable: false,
      repeat: false,
    };

    expect(
      shouldHandleCreationEditorUndoShortcut({ ...base, ctrlKey: true })
    ).toBe(true);
    expect(
      shouldHandleCreationEditorUndoShortcut({ ...base, metaKey: true })
    ).toBe(true);
    expect(
      shouldHandleCreationEditorUndoShortcut({
        ...base,
        ctrlKey: true,
        targetIsEditable: true,
      })
    ).toBe(false);
    expect(
      shouldHandleCreationEditorUndoShortcut({
        ...base,
        ctrlKey: true,
        shiftKey: true,
      })
    ).toBe(false);
    expect(
      shouldHandleCreationEditorUndoShortcut({
        ...base,
        metaKey: true,
        repeat: true,
      })
    ).toBe(false);
  });
});

describe("图层状态进同一条撤销记录", () => {
  beforeEach(() => clearTimelineUndoForTesting());

  it("一条记录同时带上素材、图层数量、显隐和遗留 overlay", () => {
    recordTimelineUndoSnapshot(1, timeline(2_000), {
      visualLayerState: { count: 3, hidden: [1] },
      overlays: [
        {
          id: "ov-1",
          kind: "generated-video",
          takeId: 9,
          sourceStableShotId: "shot-a",
          videoUrl: "/9.mp4",
          startFrame: 0,
          targetEndFrame: 30,
          mediaEndFrame: 30,
          endFrame: 30,
          stackOrder: 0,
          visualLayer: 2,
          leftImageId: 1,
          rightImageId: 2,
          transform: { ...DEFAULT_TIMELINE_TRANSFORM },
        },
      ],
    });
    const entry = takeCreationEditorUndoEntry(1);
    expect(entry?.kind).toBe("timeline");
    if (entry?.kind !== "timeline") return;
    expect(entry.visualLayerState).toEqual({ count: 3, hidden: [1] });
    expect(entry.overlays?.[0]).toMatchObject({ id: "ov-1", visualLayer: 2 });
  });

  /**
   * 只改显隐时素材一个字节都不变。以前去重只比 items，这一步会被整条丢掉，
   * Cmd+Z 于是跳过隐藏动作、去撤销上一次别的编辑。
   */
  it("素材没变、只有显隐变了，仍然记一条", () => {
    const items = timeline(2_000);
    recordTimelineUndoSnapshot(1, items, {
      visualLayerState: { count: 3, hidden: [] },
    });
    recordTimelineUndoSnapshot(1, items, {
      visualLayerState: { count: 3, hidden: [1] },
    });
    expect(takeCreationEditorUndoEntry(1)).toMatchObject({
      visualLayerState: { count: 3, hidden: [1] },
    });
    expect(takeCreationEditorUndoEntry(1)).toMatchObject({
      visualLayerState: { count: 3, hidden: [] },
    });
  });

  it("素材和图层状态都没变才算重复", () => {
    const items = timeline(2_000);
    recordTimelineUndoSnapshot(1, items, {
      visualLayerState: { count: 3, hidden: [1] },
    });
    recordTimelineUndoSnapshot(1, items, {
      visualLayerState: { count: 3, hidden: [1] },
    });
    expect(takeCreationEditorUndoEntry(1)).not.toBeNull();
    expect(takeCreationEditorUndoEntry(1)).toBeNull();
  });

  it("notifies subscribers and updates hasTimelineUndo across record, take, clear, and register", () => {
    let notifications = 0;
    const unsubscribe = subscribeTimelineUndo(() => {
      notifications += 1;
    });
    try {
      expect(hasTimelineUndo(9)).toBe(false);
      recordTimelineUndoSnapshot(9, timeline(1_000));
      expect(hasTimelineUndo(9)).toBe(false);
      expect(notifications).toBe(1);

      const unregister = registerTimelineUndoExecutor(9, async () => true);
      expect(hasTimelineUndo(9)).toBe(true);
      expect(notifications).toBe(2);

      takeCreationEditorUndoEntry(9);
      expect(hasTimelineUndo(9)).toBe(false);
      expect(notifications).toBe(3);

      recordTimelineUndoSnapshot(9, timeline(2_000));
      expect(hasTimelineUndo(9)).toBe(true);
      clearTimelineUndoForStory(9);
      expect(hasTimelineUndo(9)).toBe(false);

      unregister();
      const countAfterUnregister = notifications;
      unsubscribe();
      recordTimelineUndoSnapshot(9, timeline(3_000));
      expect(notifications).toBe(countAfterUnregister);
    } finally {
      unsubscribe();
    }
  });

  it("keeps hasTimelineUndo false for untouched persisted history, enables it on recordPersistedRevisionUndo, and steps back cleanly across multiple undos", async () => {
    const unregister = registerTimelineUndoExecutor(11, async () => true);
    try {
      expect(hasTimelineUndo(11)).toBe(false);
      // Syncing persisted history alone must NOT show the undo button on a clean load.
      syncPersistedUndoHistory(11, 492, [490, 491, 492, 491]);
      expect(hasTimelineUndo(11)).toBe(false);
      expect(nextPersistedUndoVersion(11)).toEqual({
        targetVersion: 491,
        currentVersion: 492,
      });

      // Recording an edit (e.g. adopt/reuse video take) enables undo until taken.
      recordPersistedRevisionUndo(11);
      expect(hasTimelineUndo(11)).toBe(true);
      expect(takeCreationEditorUndoEntry(11)).toEqual({ kind: "persisted-revision" });
      expect(hasTimelineUndo(11)).toBe(false);

      const restoredVersions: Array<{ version: number; expectedTimelineVersion: number; restoreMedia: true }> = [];
      let refreshed = 0;
      const first = await runPersistedRevisionUndo({
        storyId: 11,
        editorSessionEpoch: "ep-1",
        restore: async args => {
          restoredVersions.push({
            version: args.version,
            expectedTimelineVersion: args.expectedTimelineVersion,
            restoreMedia: args.restoreMedia,
          });
          return { status: "ok", timelineVersion: 493 };
        },
        refresh: async () => {
          refreshed += 1;
        },
      });
      expect(first).toBe(true);
      expect(refreshed).toBe(1);
      expect(restoredVersions).toEqual([
        { version: 491, expectedTimelineVersion: 492, restoreMedia: true },
      ]);

      // Simulate query refresh returning the newly created version (493) + revisions
      syncPersistedUndoHistory(11, 493, [490, 491, 492, 493]);
      // Must step back to 490, NOT ping-pong back to 492!
      expect(nextPersistedUndoVersion(11)).toEqual({
        targetVersion: 490,
        currentVersion: 493,
      });

      markPersistedUndoResult(11, 490, 494);
      syncPersistedUndoHistory(11, 494, [490, 491, 492, 493, 494]);
      expect(nextPersistedUndoVersion(11)).toBeNull();
      expect(hasTimelineUndo(11)).toBe(false);

      // A new edit resets the cursor so undo walks back from the newest version again
      recordTimelineUndoSnapshot(11, timeline(1_500));
      takeCreationEditorUndoEntry(11);
      expect(nextPersistedUndoVersion(11)).toEqual({
        targetVersion: 493,
        currentVersion: 494,
      });
    } finally {
      unregister();
    }
  });
});
