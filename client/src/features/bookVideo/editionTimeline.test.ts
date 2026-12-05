import { describe, expect, it } from "vitest";
import { readBookShotChapter } from "@shared/bookShotDocument";
import { clipPosterUrl } from "../creationEditor/videoAssetViewModel";
import { manuscriptTimeline, selectEditionShot } from "./editionTimeline";

function chapter(id: number) {
  const content = [
    ["title", "shot", "窗边", undefined],
    ["motion", "text", "视频｜4秒：固定镜头", "title"],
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
        ...(key === "switch" && { pictureAtFrame: 60 }),
      })),
    },
  });
}

describe("manuscript in the editing timeline", () => {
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
