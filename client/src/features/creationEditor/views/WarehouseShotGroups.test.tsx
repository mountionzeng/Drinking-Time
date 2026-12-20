import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { WarehouseVideoThumbnail } from "./WarehouseVideoThumbnail";
import { UiLanguageContext } from "@/features/uiLanguage/UiLanguage";
import {
  WarehouseCompletionNotice,
  WarehouseShotGroups,
} from "./WarehouseShotGroups";
import type { WarehouseShotGroup } from "../warehouseShotMedia";
import type { CreationEditorShot } from "../types";
import type { StoryMaterialState } from "@shared/storyMaterial";

vi.mock("@/lib/trpc", () => ({
  trpc: {
    storyAgent: { chatImageRevisions: { useQuery: () => ({ data: [] }) } },
    timelineMedia: { audioAssetLibrary: { useQuery: () => ({ data: [] }) } },
  },
}));
vi.stubGlobal("React", React);
afterEach(() => vi.restoreAllMocks());

const group: WarehouseShotGroup = {
  id: "a",
  shotCode: "01",
  items: [
    {
      key: "image:1",
      id: 1,
      kind: "image",
      role: "首帧",
      url: "/image/1",
      createdAt: 1,
      version: "V01",
      ready: true,
    },
    {
      key: "video:2",
      id: 2,
      kind: "video",
      role: "视频",
      url: "/video/2",
      createdAt: 2,
      version: "V01",
      durationSec: 8,
      ready: true,
    },
    {
      key: "audio:3",
      id: 3,
      kind: "audio",
      role: "音效",
      url: "/audio/3",
      createdAt: 3,
      version: "V01",
      durationSec: 1.5,
      ready: true,
    },
  ],
};
it.each([null, "removed"])("keeps the warehouse empty at an unmapped playhead (%s)", groupId => {
  const html = renderToStaticMarkup(<WarehouseShotGroups groups={[group]} groupId={groupId} loading={false}
    error={null} onSelectVideo={vi.fn()} renderImage={() => null} />);
  expect(html).toContain("播放位置没有对应镜头。");
  expect(html).not.toContain("data-warehouse-media-key");
});

it("opens the exact video from its thumbnail without requiring the caption", () => {
  const select=vi.fn(); let click: ((atSec: number) => void) | undefined;
  const create=React.createElement;
  vi.spyOn(React,"createElement").mockImplementation(((type:any,props:any,...children:any[])=>{
    if(type === WarehouseVideoThumbnail) click=props.onSelect;
    return create(type,props,...children);
  }) as typeof React.createElement);
  renderToStaticMarkup(<WarehouseShotGroups groups={[group]} groupId="a" loading={false} error={null} onSelectVideo={select} renderImage={()=>null}/>);
  click!(2.375); expect(select).toHaveBeenCalledTimes(1); expect(select).toHaveBeenCalledWith(2, 2.375);
});
it("shows newest media at the left across all kinds, preserving names and versions", () => {
  const renderImage = vi.fn((item, _group, name) => (
    <img key={item.key} src={item.url} alt={name} />
  ));
  const html = renderToStaticMarkup(
    <UiLanguageContext.Provider
      value={{ language: "en", setLanguage: vi.fn() }}
    >
      <WarehouseShotGroups
        groups={[group]}
        groupId="a"
        loading={false}
        error={null}
        onSelectVideo={vi.fn()}
        renderImage={renderImage}
      />
    </UiLanguageContext.Provider>
  );
  expect(html).toContain("Shot 01 · First frame V01");
  expect(html).toContain("Shot 01 · Videos V01");
  expect(html).toContain("8.0s");
  expect(html).toContain("1.5s");
  expect([...html.matchAll(/data-warehouse-media-key="([^"]+)"/g)].map(match => match[1]))
    .toEqual(["audio:3", "video:2", "image:1"]);
  expect(group.items.map(item => item.key)).toEqual(["image:1", "video:2", "audio:3"]);
  expect(html).not.toMatch(/按生成|镜头素材|音效/);
});

it("places succeeded media ahead of newer failed items in shot groups", () => {
  const mixed: WarehouseShotGroup = {
    id: "a",
    shotCode: "05",
    items: [
      { key: "video:10", id: 10, kind: "video", role: "视频", url: null, createdAt: 999, version: "V02", ready: false, renderState: "failed" },
      { key: "video:9", id: 9, kind: "video", role: "视频", url: "/video/9", createdAt: 500, version: "V01", durationSec: 10, ready: true },
      { key: "image:8", id: 8, kind: "image", role: "图片", url: "/image/8", createdAt: 400, version: "V01", ready: true },
    ],
  };
  const html = renderToStaticMarkup(
    <WarehouseShotGroups groups={[mixed]} groupId="a" loading={false} error={null} onSelectVideo={vi.fn()} renderImage={(item) => <img src={item.url ?? ""} />} />
  );
  expect([...html.matchAll(/data-warehouse-media-key="([^"]+)"/g)].map(match => match[1]))
    .toEqual(["video:9", "image:8", "video:10"]);
});

it("opens the receipt's exact group and describes existing media as saved, not newly rendered", () => {
  const dispatchEvent = vi.fn();
  vi.stubGlobal("window", { dispatchEvent });
  let open: (() => void) | undefined;
  const create = React.createElement;
  vi.spyOn(React, "createElement").mockImplementation(((
    type: any,
    props: any,
    ...children: any[]
  ) => {
    if (type === "button") open = props.onClick;
    return create(type, props, ...children);
  }) as typeof React.createElement);
  const html = renderToStaticMarkup(
    <WarehouseCompletionNotice
      storyId={7}
      shots={[{ stableShotId: "a", shotNo: 1 }] as CreationEditorShot[]}
      materialState={
        {
          storyId: 7,
          shots: [],
          warehouseImages: [
            {
              id: 1,
              storyId: 7,
              shotIdentity: "a",
              imageUrl: "/image/1",
              createdAt: 1,
            },
            { id: 2, storyId: 7, shotIdentity: "a", imageUrl: "/image/2", createdAt: 2 },
            { id: 3, storyId: 7, shotIdentity: "a", imageUrl: "/image/3" },
          ],
        } as unknown as StoryMaterialState
      }
    />
  );
  expect(html).toContain("最近素材：第 01 镜 · 图片 V02，已保存到");
  expect(html).not.toContain("已完成");
  open!();
  expect(dispatchEvent.mock.calls[0][0].detail).toEqual({
    storyId: 7,
    groupId: "a",
  });
});

it("surfaces sourceImageId and overlapping V1 base shot images in V2 groups without bleeding between V1 shots", async () => {
  const { buildWarehouseShotGroups } = await import("../warehouseShotMedia");
  const groups = buildWarehouseShotGroups({
    storyId: 7,
    shots: [
      { stableShotId: "v1-a", shotNo: 4 } as CreationEditorShot,
      { stableShotId: "v2-insert", shotNo: 3 } as CreationEditorShot,
      { stableShotId: "v1-other", shotNo: 5 } as CreationEditorShot,
    ],
    materialState: {
      storyId: 7,
      timeline: {
        storyId: 7,
        version: 1,
        items: [
          { stableShotId: "v1-a", timelineStartFrame: 540, durationFrames: 300, visualLayer: 0 },
          { stableShotId: "v2-insert", timelineStartFrame: 540, durationFrames: 90, visualLayer: 1 },
          { stableShotId: "v1-other", timelineStartFrame: 840, durationFrames: 180, visualLayer: 0 },
        ],
      },
      shots: [
        {
          stableShotId: "v1-a",
          shotNo: 4,
          currentImage: null,
          imageVersions: [
            { id: 2737, storyId: 7, userId: 1, shotIdentity: "v1-a", imageUrl: "/2737.png" },
            { id: 2739, storyId: 7, userId: 1, shotIdentity: "v1-a", imageUrl: "/2739.png" },
          ],
          relatedImages: [],
          currentVideo: null,
          videoTakes: [],
          timelineItem: null,
        },
        {
          stableShotId: "v2-insert",
          shotNo: 3,
          currentImage: null,
          imageVersions: [],
          relatedImages: [],
          currentVideo: null,
          videoTakes: [
            { id: 1762, storyId: 7, stableShotId: "v2-insert", sourceImageId: 2739, status: "unfollowable", videoUrl: null },
          ],
          timelineItem: null,
        },
        {
          stableShotId: "v1-other",
          shotNo: 5,
          currentImage: null,
          imageVersions: [
            { id: 2750, storyId: 7, userId: 1, shotIdentity: "v1-other", imageUrl: "/2750.png" },
          ],
          relatedImages: [],
          currentVideo: null,
          videoTakes: [],
          timelineItem: null,
        },
      ],
      unassignedImages: [],
      unassignedVideoTakes: [],
      reusableVideoTakes: [],
    } as unknown as StoryMaterialState,
  });
  const v2Group = groups.find(g => g.id === "v2-insert")!;
  const v1OtherGroup = groups.find(g => g.id === "v1-other")!;
  expect(v2Group.items.map(i => i.key)).toContain("image:2737");
  expect(v2Group.items.map(i => i.key)).toContain("image:2739");
  expect(v2Group.items.map(i => i.key)).toContain("video:1762");
  expect(v2Group.items.map(i => i.key)).not.toContain("image:2750");
  // Non-overlapping V1 shot keeps only its own assets
  expect(v1OtherGroup.items.map(i => i.key)).toEqual(["image:2750"]);
});

it("marks video cards draggable when canDragVideo returns true", () => {
  const html = renderToStaticMarkup(
    <WarehouseShotGroups
      groups={[
        {
          id: "sh-09",
          shotCode: "09",
          label: "第 09 镜",
          items: [
            {
              key: "video:1782",
              kind: "video",
              id: 1782,
              role: "视频",
              version: "V13",
              url: "/api/videos/take-1782.mp4",
              ready: true,
              renderState: "ready",
              durationSec: 5.1,
              aspectRatio: "1:1",
            } as any,
            {
              key: "video:1780",
              kind: "video",
              id: 1780,
              role: "视频",
              version: "V11",
              url: null,
              ready: false,
              renderState: "failed",
              durationSec: 5,
              aspectRatio: "1:1",
            } as any,
          ],
        } as any,
      ]}
      groupId="sh-09"
      loading={false}
      error={null}
      onSelectVideo={vi.fn()}
      renderImage={() => null}
      canDragVideo={id => id === 1782}
    />
  );
  expect(html).toContain('data-warehouse-media-key="video:1782" draggable="true"');
  expect(html).toContain('data-warehouse-media-key="video:1780" draggable="false"');
});
