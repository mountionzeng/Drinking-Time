import { describe, expect, it } from "vitest";
import { readBookShotChapter } from "@shared/bookShotDocument";
import { clipPosterUrl } from "../creationEditor/videoAssetViewModel";
import { manuscriptTimeline, selectEditionShot } from "./editionTimeline";
import { bookCutPosition } from "./bookCutSelection";
import { buildStoryboardTimingRows } from "../storyAgent/storyboardTiming";

function chapter(id: number, motion = "视频｜4秒：固定镜头", secondAt: number | null = 60) {
  const content = [
    ["title", "shot", "窗边", undefined],
    ["motion", "text", motion, "title"],
    ["voice", "text", "台词｜第 1 秒开口", "title"],
    ["line", "text", "天亮了。", "title"],
    ["main", "text", "![图片](/api/images/window.png)", "title"],
    ["switch", "text", "![图片](/api/images/sun.png)", "title"],
    ["audio", "text", "![音乐:雨声](/api/story-audio-asset/7/41)", undefined],
  ] as const;
  return readBookShotChapter({
    id,
    blocks: {
      body: content.map(r => r[2]).join("\n"),
      writingStyle: content.map(([key, format, , parentId]) => ({
        id: key,
        format,
        parentId: parentId ?? null,
        collapsed: false,
        ...(key === "line" && { videoRole: "dialogue" as const }),
        ...(key === "switch" && secondAt !== null && { pictureAtFrame: secondAt }),
      })),
    },
  });
}

describe("manuscript in the editing timeline", () => {
  it("follows the selected chapter and placed picture through a reorder using its written cut", () => {
    const selected = chapter(21,"视频｜12秒：第三秒车门打开，切到站台。",null);
    const focus = {sourceId:"book-shot-21-title",pictureBlockId:"switch"};
    for (const [index, documents] of [[chapter(8), selected],[selected, chapter(8)]].entries()) {
      const e = manuscriptTimeline({storyId:7,key:"working/21",working:true,documents});
      const timings = buildStoryboardTimingRows(e.shots,e.timelineShotIds,e.timelineItems);
      expect(bookCutPosition(focus,e.shots,timings)).toEqual({shotNo:index===0 ? 2 : 1, ms:index===0 ? 7000 : 3000});
      expect(bookCutPosition({...focus,sourceId:"book-shot-22-title"},e.shots,timings)).toBeUndefined();
    }
  });
  it("gives an authored image placement priority over a cut in the motion text", () => {
    const e=manuscriptTimeline({storyId:7,key:"snapshot",working:false,
      documents:[chapter(1,"视频｜12秒：第三秒切到窗外。",150)]});
    const timings=buildStoryboardTimingRows(e.shots,e.timelineShotIds,e.timelineItems);
    expect(bookCutPosition({sourceId:"book-shot-1-title",snapshot:true,pictureBlockId:"switch"},e.shots,timings)?.ms).toBe(5000);
  });
  it("keeps the book's picture, timed second picture, shot duration and dialogue onset", () => {
    const doc = chapter(21);
    const edition = manuscriptTimeline({
      storyId: 7,
      key: "working/21",
      working: true,
      documents: [doc],
    });
    const [shot] = edition.shots;
    expect(shot).toMatchObject({
      subject: "窗边",
      durationMs: 4000,
      dialogue: "天亮了。",
      imageUrl: "/api/images/window.png",
      publishingVideo: { draftShotId: "book-shot-21-title" },
    });
    expect(shot.imageVersions?.map(i => i.imageUrl)).toEqual([
      "/api/images/window.png",
      "/api/images/sun.png",
    ]);
    expect(shot.timelineItem?.imageClips?.[0]).toMatchObject({
      imageUrl: "/api/images/sun.png",
      offsetFrames: 60,
      durationFrames: 60,
    });
    expect(edition.extensions.subtitleTracks.tracks[0].cues[0]).toMatchObject({
      startFrame: 30,
      durationFrames: 90,
      text: "天亮了。",
    });
  });
  it("keeps snapshot fields detached and places chapter sound at the relevant chapter", () => {
    const e = manuscriptTimeline({
      storyId: 7,
      key: "snapshot",
      working: false,
      documents: [chapter(1), chapter(2)],
    });
    expect(e.shots.map(s => s.publishingVideo)).toEqual([undefined, undefined]);
    expect(new Set(e.timelineShotIds).size).toBe(2);
    expect(
      e.extensions.audioTracks.tracks
        .find(t => t.kind === "music")
        ?.clips.map(c => [c.timelineStartFrame, c.durationFrames])
    ).toEqual([
      [0, 120],
      [120, 120],
    ]);
    expect(
      e.extensions.subtitleTracks.tracks[0].cues.map(c => c.startFrame)
    ).toEqual([30, 150]);
  });
  it("plays a second-segment take at the cut while the first picture opens the shot", () => {
    const doc=chapter(21);
    const [shot]=manuscriptTimeline({storyId:7,key:"working",working:true,documents:[doc],pictures:[{
      chapterId:21,moduleId:"title",videoShotId:undefined,revision:1,timelineVersion:undefined,title:"窗边",
      durationFrames:120,placements:[],choices:[],picture:"窗边",pageUrl:"/api/images/window.png",currentUrl:"/api/images/window.png",plan:[],hasVideo:true,
      confirmedVideo:{takeId:42,url:"/api/videos/42.mp4",offsetSec:2,startSec:0,endSec:2,playbackRate:1,muted:false,poster:"/poster.jpg"},
    }]}).shots;
    expect(shot.imageUrl).toBe("/api/images/window.png");
    expect(shot.timelineItem?.visualClips?.[0]).toMatchObject({takeId:42,offsetMs:2000,durationMs:2000});
    expect(shot.durationMs).toBe(4000);
  });
  it("keeps subtitle-aligned playback segments in the manuscript editing timeline", () => {
    const doc = chapter(21);
    const [shot] = manuscriptTimeline({
      storyId: 7,
      key: "working",
      working: true,
      documents: [doc],
      pictures: [{
        chapterId: 21, moduleId: "title", videoShotId: undefined, revision: 1,
        timelineVersion: 2, title: "窗边", durationFrames: 120, placements: [],
        choices: [], picture: "窗边", pageUrl: "/api/images/window.png",
        currentUrl: "/api/images/window.png", plan: [], hasVideo: true,
        confirmedVideo: {
          takeId: 43, url: "/api/videos/43.mp4", startSec: 0, endSec: 11,
          playbackRate: 1, muted: false, poster: "/poster.jpg",
          pacingSegments: [
            { sourceStartSec: 0, sourceEndSec: 5, playbackRate: 0.75 },
            { sourceStartSec: 5, sourceEndSec: 11, playbackRate: 1.37 },
          ],
        },
      }],
    }).shots;
    expect(shot.timelineItem?.visualClips).toMatchObject([
      { takeId: 43, sourceStartSec: 0, sourceEndSec: 5, offsetMs: 0, effects: { playbackRate: 0.75 } },
      { takeId: 43, sourceStartSec: 5, sourceEndSec: 11, offsetMs: 6667, effects: { playbackRate: 1.37 } },
    ]);
  });
  it("requests thumbnails for real takes and only includes a range when it exists", () => {
    expect(clipPosterUrl({ takeId: 7, rangeId: 0, sourceStartSec: 1 })).toBe(
      "/api/video-frames/7?atSec=1.000"
    );
    expect(
      clipPosterUrl({ takeId: -1, rangeId: 0, sourceStartSec: 1 })
    ).toBeUndefined();
  });
});

it("pauses and seeks the edition timeline before selecting a known shot", () => {
  const events: unknown[] = [];
  const select = (shot: number | null) => { events.push(["select", shot]); };
  const timeline = {
    onTogglePlay: (value: boolean) => { events.push(["play", value]); },
    onSeek: (ms: number) => { events.push(["seek", ms]); },
  };
  const rows = [{ shotNo: 2, startMs: 4000 }];
  const open = selectEditionShot(timeline, rows, select);
  open(2);
  open(null);
  selectEditionShot(undefined, rows, select)(2);
  expect(events).toEqual([["play", false], ["seek", 4000], ["select", 2], ["select", null], ["select", 2]]);
});
