import { filmFrames } from "./bookFilmFrames";
import { z } from "zod";
import { bookMotionProfiles } from "./bookMotionModels";
import { frameReviewVideoBindingSchema } from "./frameReviewVideo";
import { videoObjectOrigin } from "./videoObjectOrigin";

export const BOOK_TAIL_DISSOLVE_SECONDS = 0.7;
export const BOOK_TAIL_PUSH_SECONDS = 0.3;

export async function bookVideoShotId(chapterId: number, moduleId: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(moduleId));
  const key = Array.from(new Uint8Array(digest, 0, 16), byte => byte.toString(16).padStart(2, "0")).join("");
  return `book:${chapterId}:${key}`;
}

export const warehouseVideoSequenceInput = z.object({
  storyId: z.number().int().positive(),
  stableShotId: z.string().trim().min(1).max(128),
  imageIds: z
    .array(z.number().int().positive())
    .min(1)
    .max(5)
    .refine((ids) => new Set(ids).size === ids.length, "请选择不同的图片"),
  /** 允许非整数段（已批准的放宽）：供应商可能取整，报价必须提示总长风险。 */
  segmentSeconds: z.number().min(1).max(10),
  secondCues: z.array(z.array(z.string().trim().min(1).max(120)).min(1).max(8)).min(1).max(4).optional(),
  objectOrigin: videoObjectOrigin.optional(),
  prompt: z.string().trim().min(1).max(1200),
  motionProfile: z.enum(bookMotionProfiles).optional(),
  cameraMoves: z.tuple([z.string().trim().min(1).max(180),z.string().trim().min(1).max(180)]).optional(),
  review: frameReviewVideoBindingSchema.optional(),
  bookCut: z.object({
    chapterId: z.number().int().positive(),
    moduleId: z.string().min(1).max(100),
    durationSec: z.number().int().min(2).max(20),
    sourceTakeId: z.number().int().positive().optional(),
    fromSelection: z.literal(true).optional(),
    coverageFrames: filmFrames.optional(),
    sameSceneShot: z.number().int().positive().optional(),
    fallbackFromTakeId: z.number().int().positive().optional(),
    onlySegment: z.union([z.literal(1), z.literal(2)]).optional(),
    edit: z.object({
      turnId:z.string().uuid(),
      directions:z.tuple([z.string().trim().min(1).max(4000).nullable(),z.string().trim().min(1).max(4000).nullable()]),
      keepFromTakeId:z.number().int().positive().optional(),
    }).optional(),
    revision: z.object({ request:z.string().trim().min(1).max(500), pushBeforeDissolve:z.boolean() }).optional(),
    previousTail: z.object({ takeId: z.number().int().positive(), endSec: z.number().positive() }).optional(),
  }).optional(),
});
export type WarehouseVideoSequenceInput = z.infer<
  typeof warehouseVideoSequenceInput
>;
type BookBeat = {direction:string;camera:string;performance:string;ending:string};

const cameraInstruction = /镜头|摄影机|机位|相机|跟拍|手持|推近|拉远|运镜/u;
const holdDuration = /停(?:留|住|顿)?\s*[一二两三四五六七八九十半点\d.]+\s*秒/u;
const endingInstruction = /^最后|结尾|片尾|收尾|停留/u;
const entersRoom = /(?:进|进入|走入|迈入|抬入)(?:了)?(?:这(?:个|扇|道)?|那(?:个|扇|道)?)?(?:屋|门|室内)/u;

function bookBeatEdits(notes:string, initial:Partial<Omit<BookBeat,"direction">>={}) {
  const beat = {...initial};
  for (const line of notes.split("\n").map(text=>text.trim()).filter(Boolean)) {
    const clauses = line.split(/[。；，,]/u).map(s=>s.trim()).filter(Boolean);
    const camera = clauses.filter(s=>cameraInstruction.test(s));
    const ending = clauses.filter(s=>endingInstruction.test(s) || holdDuration.test(s));
    const action = clauses.filter(s=>!camera.includes(s) && !ending.includes(s));
    const hold=ending.map(s=>s.match(holdDuration)?.[0]).filter(Boolean).at(-1);
    const previousHold=beat.ending?.match(holdDuration)?.[0];
    if (camera.length) {
      beat.camera=camera.join("，");
      if (!ending.length && beat.ending) {
        // A previous ending can mention the camera position. Keep its hold time when the camera moves.
        beat.ending=beat.ending.split(/[，,。]/u).map(s=>cameraInstruction.test(s) ? s.match(holdDuration)?.[0] : s).filter(Boolean).join("，") || undefined;
      }
    } else if (hold && beat.camera) {
      beat.camera=beat.camera.replace(holdDuration,hold);
    }
    if (action.length) {
      beat.performance=action.join("，");
      delete beat.ending;
    }
    if (ending.length) {
      const onlyHold=hold && ending.length===1 && /^(?:最后|结尾)?(?:再|多|只)?$/u.test(ending[0].replace(hold,""));
      if (onlyHold && beat.ending) {
        beat.ending=holdDuration.test(beat.ending) ? beat.ending.replace(holdDuration,hold) : [beat.ending,hold].join("，");
      } else {
        const keepHold=previousHold && !hold && entersRoom.test(line) && !/(?:不停|不要停|直接切|取消停留)/u.test(line);
        beat.ending=[...ending,...(keepHold ? [previousHold] : [])].join("，");
      }
    }
  }
  return beat;
}

export function mergeBookBeatNotes(previous:string | null, next:string) {
  const {performance,camera,ending}=bookBeatEdits([previous,next].filter(Boolean).join("\n"));
  // Chat keeps every original turn. Send only the instructions still in effect to the model.
  return [...new Set([performance,ending,camera].flatMap(field=>field?.split("，") ?? []))].join("，");
}

export function revisedBookBeat(original:BookBeat, notes?:string | null):BookBeat {
  if (!notes) return original;
  const edits=bookBeatEdits(notes,original);
  const beat={...original,...edits,ending:edits.ending ?? "停在本段新动作完成后的位置"};
  if (entersRoom.test(beat.performance)) {
    // Resolve a pronoun against the shot's written action, including anything being carried.
    const entry=original.performance.split(/[，,。]/u).find(s=>entersRoom.test(s));
    if (entry) beat.performance=beat.performance.replace(/^(?:他们|她们|人物|两人)(?:是|要)?(?:走|抬|迈)?进[^，,。]*/u,entry.replace(/^目送/u,""));
    const ending=beat.ending.split("，").filter(s=>s!==beat.camera);
    if(ending.some(s=>holdDuration.test(s))) beat.ending=ending.join("，");
  }
  beat.direction=[beat.camera,beat.performance,beat.ending].join("。");
  return beat;
}
export function warehouseSequencePairs(imageIds: readonly number[]) {
  return imageIds.slice(1).map((id, index) => [imageIds[index], id] as const);
}

export const warehouseCueOpeningInput = warehouseVideoSequenceInput.pick({
  storyId: true, stableShotId: true, prompt: true, objectOrigin: true,
}).extend({
  messageId: z.string().uuid(),
  imageId: z.number().int().positive(),
  referenceIds: z.array(z.number().int().positive()).max(8),
  seconds: z.array(z.string().trim().min(1).max(120)).min(1).max(10),
});
export type WarehouseCueOpeningInput = z.infer<typeof warehouseCueOpeningInput>;
