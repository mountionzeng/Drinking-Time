import { readBookShotChapter } from "../../shared/bookShotDocument";
import { moduleImageTasks } from "../repositories/bookModuleImageTasks";
import { listChapters } from "../repositories/chapters";
import { getImageTaskStore } from "../repositories/imageGenerationTasks";
import { getStoryById } from "../repositories/stories";
import { jsonRecord } from "../repositories/storyValues";
import { getStoryMaterialState } from "./storyMaterials";

/** Only explicit shot links, page images and owned book receipts establish membership. */
export async function bookShotPictures(scope: { storyId: number; userId: number }) {
  const { storyId, userId } = scope;
  const story = await getStoryById(storyId, userId);
  if (!story) throw new Error("无法读取本故事。");
  const chapters = (await listChapters(storyId, userId, "storyboard")).filter(c => !c.blocks.shotTextOrigin);
  if (!chapters.length) return [];
  const [material, stored] = await Promise.all([
    getStoryMaterialState(storyId, userId),
    getImageTaskStore().then(store => store.listBookResults(userId, storyId)),
  ]);
  if (!material) throw new Error("无法读取本故事素材。");
  const body = jsonRecord(story.body);
  const links = (Array.isArray(body.shots) ? body.shots : []).map(jsonRecord);
  const tasks = [...moduleImageTasks(body).filter(t => t.status === "succeeded" && !t.composition), ...stored];
  const archive = (material.warehouseImages ?? []).filter(i => i.availability !== "missing" && i.status !== "rejected");
  return chapters.flatMap(chapter => readBookShotChapter(chapter).shots.map(shot => {
    const linked = links.filter(row => jsonRecord(row.publishingVideo).draftShotId === shot.id);
    const link = linked.length === 1 ? linked[0] : undefined;
    const stableId = link && (link.stableShotId ?? link.shotIdentity ?? link.shotKey);
    const video = material.shots.find(s => s.stableShotId === stableId);
    const pages = shot.images.filter(i => !i.videoUrl).map(i => i.url);
    const currentUrl = video?.currentImage?.imageUrl ?? pages[0];
    const sourceIds = new Set(shot.sourceModuleIds);
    const imageIds = new Set(video?.imageVersions.map(i => i.id));
    for (const task of tasks) {
      if (task.chapterId !== chapter.id) continue;
      if (task.shotModuleId ? task.shotModuleId !== shot.moduleId : !sourceIds.has(chapter.id + ":" + task.moduleId)) continue;
      for (const c of task.candidates ?? []) imageIds.add(c.imageId);
    }
    const choices = archive.filter(i => imageIds.has(i.id) || pages.includes(i.imageUrl) || i.imageUrl === currentUrl).map(i => ({
      id: i.id, url: i.imageUrl, name: "#" + i.id,
      status: i.imageUrl === currentUrl ? "current" as const : pages.includes(i.imageUrl) ? "page" as const : "candidate" as const,
    }));
    return { chapterId: chapter.id, moduleId: shot.moduleId, videoShotId: video?.stableShotId, title: shot.title,
      pageUrl: pages[0], currentUrl, hasVideo: Boolean(video?.currentVideo), choices };
  }));
}
