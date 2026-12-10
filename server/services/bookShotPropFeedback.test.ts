import { expect, it } from "vitest";
import { shotPropFeedback, withdrawBookProp } from "./bookShotPropFeedback";
import type { Task } from "./storyboardImageTask";

const frame = { suspended: { instrument: "吊带", cargo: "画轴" } };
const receiving = { receiving: { ...frame.suspended, receiver: "馆员", atWallFoot: false, optionalPerson: false } };
const roots = new Set([1]);
const asset = (id: number, parentImageId: number | null) => ({
  id, parentImageId, imageUrl: "/api/images/" + id + ".png", status: "pending" as const, availability: "available" as const,
});
const images = [asset(1, null), asset(2, 1), asset(3, 2)];
function edit(instruction: string, parent = 1, id = 2): Task {
  const key = "example-" + id;
  return { id: key, requestId: key, shotIdentity: "book-chat:" + key, status: "succeeded",
    meta: { prompt: "", instruction, shotNo: null, generationType: "inpaint", parentImageId: parent, detached: true },
    result: { status: "ok", imageId: id, imageUrl: images[id - 1].imageUrl,
      candidates: [{ imageId: id, imageUrl: images[id - 1].imageUrl }] } };
}
const rule = "本镜后续画面里出现画轴时，沿用同一捆蓝色画轴";
const first = edit("让馆员转身。" + rule + "。保持这个角度。");

it("carries the same prop into the receiving and suspended beats, without borrowing the source pose", () => {
  for (const beat of [frame, receiving]) {
    const ref = shotPropFeedback(beat, roots, [first], images, "");
    expect(ref).toMatchObject({ imageId: 2, kind: "content", autoUse: "object" });
    expect(ref?.use).toContain(rule);
    expect(ref?.use).not.toMatch(/转身|这个角度/);
  }
  expect(shotPropFeedback({}, roots, [first], images, "")).toBeUndefined();
});

it("follows the latest edit in the same image lineage and respects later reversals", () => {
  const newer = edit("本镜后续画面里的画轴改为沿用同一捆红色画轴", 2, 3);
  expect(shotPropFeedback(frame, roots, [first, newer], images, "")).toMatchObject({ imageId: 3 });
  const revoked = edit("本镜后续画面里的画轴不用再沿用这一捆", 2, 3);
  expect(shotPropFeedback(frame, roots, [first, revoked], images, "")).toBeUndefined();
  expect(shotPropFeedback(frame, roots, [first], images, "把画轴换成书")).toBeUndefined();
});

it("only shares a matching subject on explicit successful edits from this shot", () => {
  for (const text of ["只修改本张的画轴", "本镜后续画面里不要沿用这捆画轴", "修改画轴。其他图片要沿用同一捆鲜花"]) {
    expect(shotPropFeedback(frame, roots, [edit(text)], images, "")).toBeUndefined();
  }
  expect(shotPropFeedback(frame, roots, [edit("调整本张的画轴。其他图片都沿用同一捆。")], images, "")?.imageId).toBe(2);
  for (const text of ["如果后续图片沿用画轴呢？", "本镜后续图片里的画轴。沿用同一捆吗？", "其他图片试用同一捆画轴",
    "只改本张的画轴，其他图片都沿用同一只茶杯"]) {
    expect(shotPropFeedback(frame, roots, [edit(text)], images, "")).toBeUndefined();
  }
  expect(shotPropFeedback(frame, new Set([88]), [first], images, "")).toBeUndefined();
  expect(shotPropFeedback(frame, roots, [{ ...first, status: "failed" }], images, "")).toBeUndefined();
  expect(shotPropFeedback(frame, roots, [{ ...first, shotIdentity: "another-shot" }], images, "")).toBeUndefined();
  for (const last of [{ ...images[1], status: "rejected" as const }, { ...images[1], availability: "missing" as const }, asset(2, 99)]) {
    expect(shotPropFeedback(frame, roots, [first], [images[0], last], "")).toBeUndefined();
  }
});

it("withdraws only the named prop and never revives an older reference on a later quote", () => {
  const tasks = [first, edit("本镜其他图片里的画轴沿用同一捆。本镜其他图片里的茶杯也沿用同一只。", 2, 3)];
  withdrawBookProp(tasks, 3, "#3 的画轴不再沿用", 4);
  expect(shotPropFeedback(frame, roots, tasks, images, "")).toBeUndefined();
  expect(shotPropFeedback({props:["茶杯"]}, roots, tasks, images, "")?.imageId).toBe(3);
});
