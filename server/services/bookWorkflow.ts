import { manuscriptReadings, pagesAsSources } from "./manuscriptPageReadings";
import { storySourceMemory, storySourceReferenceRule, withStoryMemory } from "../../shared/storyMemoryDocument";
import { castBasis, characterReviewBasis, pictureCastDescription, pictureCastKey, storyCharactersForBook, type BookCharacter, type BookCharacterEdit, type PictureCastTarget } from "../../shared/bookCharacters";
import { resolveShotAction } from "../../shared/bookShotActions";
import { beginLiveManuscript } from "./liveManuscript";
import { namedTrialLabel, requestsWholeStoryboardRewrite } from "../../shared/storyboardTrial";
import { editTrialTexts, importedReading, organizeChapterCues, trialEditor, trialImport } from "./storyboardTrial";
import { routeStoryboardCues } from "../../shared/routeStoryboardCues";
import { bookProductionChapters, expandShotDescriptions, isSeparateStoryboard, sceneSetting, shotFormatGuide, storyboardUsesScenes } from "../../shared/bookShotFormat";
import { needsFilmSubject } from "../../shared/creativeConversation";
import { storyboardEmotionBrief } from "../../shared/creationEmotion";
import { storyEmotion } from "./creationEmotion";
import { readVideoWorkflow } from "../../shared/videoWorkflow";
import { createHash, randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  currentManuscript,
  manuscriptLabel,
  readBookWorkflow,
  versionReference,
  type BookWorkflowState,
  type ConversionDraft,
  type CreationIntent,
  type ManuscriptContent,
  type ManuscriptKind,
  type ManuscriptReference,
  type ManuscriptSource,
  type VersionActor,
} from "../../shared/bookWorkflow";
import {
  validWritingStyle,
  writingModuleTexts,
  type BookWritingStyle,
} from "../../shared/bookWritingStyle";
import { inlineChatParts, hasInlineChatImages } from "../../shared/inlineChatImages";
import { bookPictureLookup, bookPicturesForConversion } from "./bookPictureVersions";
import { findStoryPictures } from "./storyPictureRecall";
import { bookImageText, readBookImage } from "../../shared/bookImageBlock";
import { readBookAudio } from "../../shared/bookAudioBlock";
import { getStoryById } from "../repositories/stories";
import { listChapters } from "../repositories/chapters";
import {
  bookEntry,
  manuscriptRows,
  mutateBookWorkflow,
} from "../repositories/bookWorkflow";
import { quoteStoryboardCompute, runPublishingVideoStoryboardTextCompute } from "./publishingVideoStoryboard";
import { STORY_VISUAL_NARRATIVE_DIRECTION } from "./storyVisualNarrative";
import { readBookAdoptedExamples, adoptedWritingContext } from "./bookAdoptedExamples";

function writingSources(body:unknown,request:string,examples:string) {
  return [storySourceMemory(body,request),examples].filter(Boolean).join("\n\n");
}

type Owner = { storyId: number; userId: number };
type ActorInput = Owner & { actor: VersionActor };
const conflict = (message = "稿件已有新修改，请保存并重新核对后继续。") =>
  new TRPCError({ code: "CONFLICT", message });
const bad = (message: string) =>
  new TRPCError({ code: "BAD_REQUEST", message });
export {
  manuscriptContents,
  manuscriptFingerprint,
} from "./manuscriptSnapshot";
import {
  manuscriptContents,
  manuscriptFingerprint,
} from "./manuscriptSnapshot";
function appendVersion(
  state: BookWorkflowState,
  input: {
    id: string;
    kind: ManuscriptKind;
    chapters: ManuscriptContent[];
    intent: CreationIntent;
    actor: VersionActor;
    summary: string;
    source?: ManuscriptSource;
    aiAssisted?: boolean;
  }
) {
  if (!input.chapters.length) throw bad("请先写入稿件内容");
  if (state.versions.length >= 200)
    throw bad("版本记录已达容量上限，历史仍保留，请新建作品继续。");
  const version = {
    id: input.id,
    kind: input.kind,
    number:
      Math.max(
        0,
        ...state.versions.filter(v => v.kind === input.kind).map(v => v.number)
      ) + 1,
    name: input.intent.purpose.slice(0, 100),
    createdAt: Date.now(),
    intent: input.intent,
    author: input.actor,
    confirmedBy: input.actor,
    editedBy: input.actor,
    aiAssisted:
      input.aiAssisted ?? input.chapters.some(c => c.blocks.containsAiText),
    summary: input.summary,
    parentId: state.current[input.kind],
    source: input.source,
    chapters: manuscriptContents(input.chapters),
    fingerprint: manuscriptFingerprint(input.chapters),
  };
  state.versions.push(version);
  state.current[input.kind] = version.id;
  return version;
}
export async function getBookWorkflow(input: Owner) {
  const story = await getStoryById(input.storyId, input.userId);
  if (!story) throw new TRPCError({ code: "NOT_FOUND", message: "故事不存在" });
  const state = readBookWorkflow(
    (story.body as Record<string, unknown>)?.bookWorkflow
  );
  const videoVersions=readVideoWorkflow((story.body as Record<string,unknown>)?.videoWorkflow).versions;
  for(const draft of state.conversions) if(draft.source.kind==="video") {
    const version=videoVersions.find(v=>v.id===(draft.source.kind==="video"?draft.source.videoVersionId:undefined)||v.id===draft.source.id);
    if(version)draft.source.number=version.number;
  }
  const rows = await listChapters(input.storyId, input.userId, "all");
  const drafts = Object.fromEntries(
    (["text", "storyboard"] as const).map(kind => {
      const chapters = manuscriptRows(rows, kind),
        current = currentManuscript(state, kind);
      const fingerprint = manuscriptFingerprint(chapters);
      return [
        kind,
        {
          count: chapters.length,
          fingerprint,
          dirty: current?.fingerprint !== fingerprint,
          version: current ? versionReference(current) : null,
        },
      ];
    })
  ) as Record<
    ManuscriptKind,
    {
      count: number;
      fingerprint: string;
      dirty: boolean;
      version: ManuscriptReference | null;
    }
  >;
  return {
    state,
    drafts,
    characters: storyCharactersForBook((story.body as Record<string, unknown>)?.characters),
    preferredKind: bookEntry(rows, state).kind,
  };
}

export async function confirmBookCharacters(input: Owner & { expected: string; people: BookCharacter[]; versionId?: string; picture?: PictureCastTarget; profileOnly?: boolean; pictureEdit?: {name:string;restoreAt?:number} }) {
  if (input.profileOnly && (!input.versionId || input.picture || input.people.length !== 1)) throw bad("请从当前稿件选择一个人物。");
  if (input.pictureEdit && (!input.picture || input.profileOnly || input.people.length)) throw bad("请指定要调整人物的画面。");
  const ids = new Set(input.people.flatMap(p => [p.outfitReference?.imageId, p.identityImageId].filter((id): id is number => Boolean(id))));
  if (ids.size) {
    const { loadAuthorizedStoryImage } = await import("../persistence/storyVisualPersistence");
    for (const imageId of ids) {
      const image = await loadAuthorizedStoryImage({...input,imageId});
      if (!image?.imageUrl || image.userId !== input.userId) throw bad("这张人物参考图不属于当前故事。");
    }
  }
  return mutateBookWorkflow(input, ({body,state,rows}) => {
    const version = state.versions.find(v => v.id === input.versionId && state.current[v.kind] === v.id);
    if (input.versionId && !version) throw conflict("稿件版本已变化，请重新核对人物。");
    const target = input.picture;
    const key = target && pictureCastKey(target.chapterId,target.moduleId);
    if (target) {
      const chapter = manuscriptRows(rows,"storyboard").find(c => c.id === target.chapterId);
      const style = chapter?.blocks.writingStyle ?? [];
      const texts = writingModuleTexts(chapter?.blocks.body ?? "", style);
      const modules = style.map((r,i)=>({...r,text:texts[i]}));
      const cue = resolveShotAction(modules,modules.findIndex(r=>r.id===target.moduleId));
      if (!cue || cue.output !== "image" || pictureCastDescription(cue.parts,cue.prompt).description !== target.description)
        throw conflict("这张图的描述已变化，请重新核对人物。");
    }
    const roster = storyCharactersForBook(body.characters);
    const priorSelection = input.profileOnly ? undefined : key ? state.pictureCast?.[key] : version && state.characterReviewedVersions?.[version.kind];
    if (characterReviewBasis(roster,priorSelection) !== input.expected)
      throw conflict("人物资料已有更新，请重新核对。");
    const names = input.people.map(p=>p.name);
    if (new Set(names).size !== names.length) throw bad("人物称呼重复，请合并后确认。");
    const alias = roster.find(person => person.aliases?.some(name=>names.includes(name)));
    if (alias) throw bad("请使用该人物的主称呼「"+alias.name+"」。");
    const records = Array.isArray(body.characters) ? [...body.characters] : [];
    for (const person of input.people) {
      const at = records.findIndex(r=>r?.name?.trim?.() === person.name);
      const before = records[at];
      const previous = roster.find(row => row.name === person.name);
      const confirmedAt = previous?.confirmedAt && previous.role === person.role && previous.oneLiner === person.oneLiner &&
        (person.outfitReference === undefined || previous.outfitReference?.imageId === person.outfitReference?.imageId) &&
        (person.identityImageId === undefined || (previous.identityImageId ?? null) === person.identityImageId)
        ? previous.confirmedAt : Date.now();
      const next = {...before, ...person, ...(before?.description !== undefined ? {description:person.oneLiner} : {}), confirmedAt};
      if (before?.bookArchived) delete next.bookArchived;
      if (at < 0) records.push(next); else records[at] = next;
    }
    if (!input.pictureEdit) {
      body.characters = records;
      if (state.removedCharacterNames) {
        const restored = new Set(storyCharactersForBook(records).filter(p=>names.includes(p.name)).flatMap(p=>[p.name,...(p.aliases ?? [])]));
        state.removedCharacterNames = state.removedCharacterNames.filter(name=>!restored.has(name));
      }
      Object.assign(body, withStoryMemory(body));
    }
    if (target && key) {
      const previous = state.pictureCast?.[key];
      const basis = castBasis(target.description);
      const excluded = new Set(previous?.excludedNames);
      let selected: string[] | undefined = names;
      const edit = input.pictureEdit;
      if (edit) {
        selected = previous?.basis === basis ? previous.names?.filter(n=>n!==edit.name) : undefined;
        if (edit.restoreAt !== undefined) {
          if (!excluded.delete(edit.name)) throw conflict("这项移除操作已有更新。");
          selected?.splice(edit.restoreAt,0,edit.name);
        } else excluded.add(edit.name);
      } else {
        if (!names.length) excluded.clear(); // The author confirmed the whole picture has no cast.
        for (const name of names) excluded.delete(name);
      }
      if (selected || excluded.size) (state.pictureCast ??= {})[key] = {basis,...(selected && {names:selected}),...(excluded.size ? {excludedNames:[...excluded]} : {})};
      else if (state.pictureCast) delete state.pictureCast[key];
    }
    if (version && !target && !input.profileOnly) (state.characterReviewedVersions ??= {})[version.kind] = {versionId: version.id, names};
    return {result:{revision:state.revision + 1, characters:storyCharactersForBook(records), pictureCast:state.pictureCast, characterReviewedVersions:state.characterReviewedVersions}};
  });
}

/** Edit the story identity while keeping the original words and artwork intact. */
export async function editBookCharacter(input: Owner & { expected: number; edit: BookCharacterEdit }) {
  return mutateBookWorkflow(input, ({body,state}) => {
    if (state.revision !== input.expected) throw conflict("人物资料已有更新，请重新核对。");
    const edit = input.edit;
    const records = Array.isArray(body.characters) ? [...body.characters] : [];
    const roster = storyCharactersForBook(records);
    const from = roster.find(p=>p.name===edit.from || p.aliases?.includes(edit.from));
    if (!from) throw bad("找不到人物「"+edit.from+"」。");
    const sourceIndex = records.findIndex(p=>p?.name?.trim?.() === from.name && !p.bookArchived);
    const source = records[sourceIndex];
    const names = new Set([from.name,...(from.aliases ?? [])]);
    let kept: string | undefined;
    if (edit.kind === "remove") {
      records[sourceIndex] = {...source,bookArchived:true};
      state.removedCharacterNames = [...new Set([...(state.removedCharacterNames ?? []),...names])];
    } else {
      const to = roster.find(p=>p.name===edit.to || p.aliases?.includes(edit.to));
      if (edit.kind === "merge" && !to) throw bad("找不到要保留的人物「"+edit.to+"」。");
      if (edit.kind === "rename" && to && to !== from) throw bad("这个称呼已有档案，请选择合并。");
      if (edit.kind === "rename" && records.some(p=>p?.bookArchived && p.name===edit.to)) throw bad("这个称呼已有已移除的档案。");
      kept = edit.kind === "merge" ? to!.name : edit.to;
      const targetIndex = to && to !== from ? records.findIndex(p=>p?.name?.trim?.() === to.name && !p.bookArchived) : sourceIndex;
      const target = records[targetIndex];
      const aliases = [...new Set([...(to?.aliases ?? []),...names])].filter(name=>name!==kept);
      records[targetIndex] = {...source,...target,name:kept,aliases,
        role:to?.role || from.role,
        oneLiner:to?.oneLiner || from.oneLiner,
        ...(target.description !== undefined || source.description !== undefined ? {description:to?.oneLiner || from.oneLiner} : {}),
        identityImageId:to?.identityImageId ?? from.identityImageId ?? null,
        outfitReference:to?.outfitReference ?? from.outfitReference ?? null,
        confirmedAt:to?.confirmedAt ?? from.confirmedAt ?? Date.now()};
      if (targetIndex !== sourceIndex) records.splice(sourceIndex,1);
      if (state.removedCharacterNames) state.removedCharacterNames = state.removedCharacterNames.filter(name=>name!==kept && !aliases.includes(name));
    }
    const update = (list: string[]) => [...new Set(list.flatMap(name=>names.has(name) ? kept ? [kept] : [] : [name]))];
    for (const cast of Object.values(state.pictureCast ?? {})) {
      if (cast.names) cast.names = update(cast.names);
      if (cast.excludedNames) cast.excludedNames = update(cast.excludedNames).filter(name=>!cast.names?.includes(name));
    }
    for (const review of Object.values(state.characterReviewedVersions ?? {})) review.names = update(review.names);
    body.characters = records;
    Object.assign(body, withStoryMemory({...body,bookWorkflow:state}));
    return {result:{revision:state.revision+1,from:from.name,kept}};
  });
}
export async function saveManuscriptVersion(
  input: ActorInput & {
    id: string;
    kind: ManuscriptKind;
    intent: CreationIntent;
    summary: string;
    expectedFingerprint: string;
  }
) {
  return mutateBookWorkflow(input, ({ state, rows }) => {
    const existing = state.versions.find(v => v.id === input.id);
    if (existing) {
      if (
        existing.kind !== input.kind ||
        existing.fingerprint !== input.expectedFingerprint ||
        JSON.stringify(existing.intent) !== JSON.stringify(input.intent) ||
        existing.summary !== input.summary
      )
        throw conflict("请求编号已被其他版本使用");
      return { result: existing };
    }
    const chapters = manuscriptRows(rows, input.kind);
    if (manuscriptFingerprint(chapters) !== input.expectedFingerprint)
      throw conflict();
    return {
      result: appendVersion(state, {
        ...input,
        chapters,
        source: currentManuscript(state, input.kind)?.source,
      }),
    };
  });
}
export async function restoreManuscriptVersion(
  input: ActorInput & {
    id: string;
    versionId: string;
    expectedFingerprint: string;
  }
) {
  return mutateBookWorkflow(input, ({ state, rows }) => {
    const existing = state.versions.find(v => v.id === input.id);
    if (existing) {
      if (existing.source?.id !== input.versionId) throw conflict();
      return { result: existing };
    }
    const previous = state.versions.find(v => v.id === input.versionId);
    if (!previous) throw bad("版本不存在");
    const chapters = manuscriptRows(rows, previous.kind);
    if (manuscriptFingerprint(chapters) !== input.expectedFingerprint)
      throw conflict();
    const current = currentManuscript(state, previous.kind);
    if (chapters.length && current?.fingerprint !== input.expectedFingerprint)
      appendVersion(state, {
        ...input,
        id: randomUUID(),
        kind: previous.kind,
        intent: current?.intent ?? previous.intent,
        chapters,
        summary: "恢复历史前保留的草稿",
      });
    const version = appendVersion(state, {
      ...input,
      kind: previous.kind,
      chapters: previous.chapters,
      intent: previous.intent,
      source: versionReference(previous),
      summary: `基于${manuscriptLabel(previous.kind)} V${previous.number}恢复`,
      aiAssisted: previous.aiAssisted,
    });
    return {
      result: version,
      replace: { kind: previous.kind, chapters: version.chapters },
    };
  });
}

const modelSchema = z.object({
  chapters: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        modules: z
          .array(
            z.preprocess(
              value => {
                // Referenced media supplies its own content; no generated text is needed.
                if (value && typeof value === "object" && !Array.isArray(value)) {
                  const module = value as Record<string, unknown>;
                  const media = typeof module.media === "string" && /^(0|[1-9]\d*)$/.test(module.media)
                    ? Number(module.media)
                    : module.media;
                  if (module.format === "text" && media !== undefined && module.text === undefined)
                    return { ...module, media, text: "" };
                  if (media !== module.media) return { ...module, media };
                }
                return value;
              },
              z.object({
                format: z.enum(["text", "heading1", "heading2", "scene", "shot"]),
                text: z.string().max(12000),
                parent: z.number().int().nonnegative().nullable(),
                media: z.number().int().nonnegative().optional(),
                dialogue: z.boolean().optional(),
              })
            )
          )
          .min(1)
          .max(1000),
      })
    )
    .min(1)
    .max(100),
});
// Older providers may still return scene wrappers. Carry their setting into the
// shots they contained. Scene numbers alone have no production content.
function normalizeStoryboardParents(modules: z.infer<typeof modelSchema>["chapters"][number]["modules"], showScenes: boolean) {
  const result: typeof modules = [];
  let sceneParent: number | null = null;
  let setting: string | undefined;
  let usedSetting = false;
  let shot: number | null = null;
  function startShot(title: string) {
    shot = result.length;
    result.push({ format: "shot", text: title, parent: sceneParent });
    if (!showScenes && setting) result.push({ format: "text", text: setting, parent: shot });
    usedSetting = true;
  }
  function finishSetting() {
    if (setting && !usedSetting) startShot("镜头");
    setting = undefined;
    sceneParent = null;
  }
  for (const [index, module] of modules.entries()) {
    if (module.parent !== null && module.parent >= index) throw bad("转换稿层级顺序无效");
    if (module.format === "scene") {
      if (module.parent !== null || module.media !== undefined || module.dialogue) throw bad("分镜资料归属不明确");
      finishSetting();
      setting = sceneSetting(module.text);
      if (showScenes) {
        sceneParent = result.length;
        result.push(module);
      }
      shot = null;
      usedSetting = false;
      continue;
    }
    if (module.format === "shot") {
      if (module.parent === null) {
        if (usedSetting) finishSetting();
      } else if (setting === undefined) throw bad("镜头应独立排列");
      startShot(module.text);
      if (module.media !== undefined) result.push({ format: "text", text: "", media: module.media, parent: shot });
      continue;
    }
    if (module.format !== "text") throw bad("转换稿件类型不匹配");
    if (shot === null) {
      if (setting === undefined && module.media === undefined) throw bad("分镜正文需要归属镜头");
      startShot("镜头");
    }
    result.push({ ...module, parent: shot });
  }
  finishSetting();
  return result;
}
const mediaText = (text: string) =>
  Boolean(readBookImage(text) || readBookAudio(text));
export function conversionSource(chapters: ManuscriptContent[]) {
  return chapters.map(chapter => {
    const modules = writingModuleTexts(
      chapter.blocks.body,
      chapter.blocks.writingStyle
    );
    if (
      chapter.blocks.writingStyle &&
      !validWritingStyle(chapter.blocks.body, chapter.blocks.writingStyle)
    )
      throw bad("稿件结构未完整保存");
    if (
      modules.some(text => !mediaText(text) && text.split("\n").some(mediaText))
    )
      throw bad("图片或声音与正文混在同一模块，请先将媒体放为独立模块再转换。");
    const urls = new Set(
      modules.flatMap(text => {
        const image = readBookImage(text);
        return image ? [image.url] : [];
      })
    );
    if (
      chapter.layout?.pages.some(page =>
        page.modules.some(
          module => module.kind === "image" && !urls.has(module.imageUrl)
        )
      )
    )
      throw bad(
        "旧排版还有独立图片，请先放入对应正文位置，确保转换后素材归属明确。"
      );
    return { title: chapter.title, modules, media: modules.filter(mediaText) };
  });
}
export function applyConversion(
  source: ManuscriptContent[],
  target: ManuscriptKind,
  value: unknown,
  showScenes = false,
  keepAllSourceMedia = true
): ManuscriptContent[] {
  const parsed = modelSchema.parse(value),
    originals = conversionSource(source);
  if (parsed.chapters.length !== source.length)
    throw bad("转换遗漏了源章节，原稿仍保留");
  return parsed.chapters.map((chapter, index) => {
    const media = originals[index].media,
      used = new Set<number>();
    const style: BookWritingStyle = [],
      texts: string[] = [];
    const modules = target === "storyboard" ? normalizeStoryboardParents(chapter.modules, showScenes) : chapter.modules;
    const originalShots = source[index].blocks.writingStyle?.filter(r => r.format === "shot");
    const sameTrialShot = source[index].blocks.shotTextOrigin && originalShots?.length === 1 && modules.filter(m => m.format === "shot").length === 1
      ? originalShots[0].id : undefined;
    modules.forEach((module, i) => {
      if (
        (target === "text" && ["scene", "shot"].includes(module.format)) ||
        (target === "storyboard" &&
          ["heading1", "heading2"].includes(module.format))
      )
        throw bad("转换稿件类型不匹配");
      let text = module.text;
      if (module.media !== undefined) {
        if (
          !media[module.media] ||
          used.has(module.media) ||
          module.format !== "text"
        )
          throw bad("转换中的素材归属无效");
        used.add(module.media);
        text = media[module.media];
      } else if (text.split("\n").some(mediaText) || /!\[[^\]]*\]\(/.test(text))
        throw bad("转换不能添加未经选择的媒体");
      if (module.parent !== null && module.parent >= i)
        throw bad("转换稿层级顺序无效");
      const parent = module.parent === null ? null : style[module.parent];
      if (
        target === "storyboard" &&
        (module.format === "scene" ? !showScenes || parent !== null : module.format === "shot" ? parent !== null && parent?.format !== "scene" : parent?.format !== "shot")
      )
        throw bad("请检查镜头层级，台词和素材需要归属镜头");
      style.push({
        id: module.format === "shot" && sameTrialShot ? sameTrialShot : randomUUID(),
        format: module.format,
        parentId: parent?.id ?? null,
        collapsed: false,
        lineCount: text.split("\n").length,
        ...(module.dialogue && module.media === undefined
          ? { videoRole: "dialogue" as const }
          : {}),
      });
      texts.push(text);
    });
    if (keepAllSourceMedia && used.size !== media.length)
      throw bad("转换遗漏了图片或声音，原稿仍保留");
    const expanded = target === "storyboard"
      ? expandShotDescriptions(texts.join("\n"), style, randomUUID)
      : { body: texts.join("\n"), writingStyle: style };
    const {body, writingStyle} = target === "storyboard" ? routeStoryboardCues(expanded.body, expanded.writingStyle, randomUUID) : expanded;
    if (
      body.length > 200000 ||
      !validWritingStyle(body, writingStyle) ||
      (target === "storyboard" && !style.some(row => row.format === "shot"))
    )
      throw bad("转换稿结构不完整");
    const { draftMirror, manuscriptArchived, storyboardScenes, ...blocks } = source[index].blocks;
    return {
      title: chapter.title,
      layout: null,
      blocks: {
        ...blocks,
        body,
        writingStyle,
        blockIds: body
          .split("\n")
          .filter(line => line.trim())
          .map(() => randomUUID()),
        manuscriptKind: target,
        ...(target === "storyboard" && showScenes ? { storyboardScenes: true } : {}),
        containsAiText: true,
      },
    };
  });
}
type FilmInput = {
  trialBase?: { id: string; revision?: number };
  chapterId?: number; request: string; target?: ManuscriptKind;
  quoteFingerprint?: string;
  conversation: Array<{ role: "user" | "assistant"; content: string }>;
};

function useScenesForDraft(request: string, conversation: FilmInput["conversation"] | undefined, chapters: ManuscriptContent[]) {
  return storyboardUsesScenes(request, conversation, chapters.some(c => c.blocks.storyboardScenes === true));
}

function conversionChapters<T extends { id: number; blocks: { body: string; shotTextOrigin?: { shotId: string } } }>(chapters: T[], input: { request: string; chapterId?: number }) {
  return bookProductionChapters(chapters, requestsWholeStoryboardRewrite(input.request, true) ? undefined : input.chapterId);
}

const filmDirection = [
  "先从作者最新要求和正文识别叙事主体：谁经历了什么、最想让观众看懂什么。材料的载体（书页、扫描件、截图、录音或文档）只说明证据从哪里来。上传材料、引用页码或旧稿的文献镜头都不代表作者想拍材料本身。",
  "按导演的顺序先做全片节拍再落到逐镜：开场用一个可见的动作、反常或悬念把观众带进现场；接着让行动、受阻、选择和后果推进。每镜交代一条新信息或情绪变化，镜尾为什么切到下一镜。按目标片长分配长短、切点和留白；让快慢、景别和声音为故事服务，避免每镜均匀慢推和旁白复述画面。",
  "每镜先决定要几张可制作的图。一个画面状态能交代清楚就用一张；动作前后、反应、信息揭示或明确改变视点确实需要不同画面时才用多张。每镜写独立的「时长：X秒」和「时长与节奏：用N张图，说明各图承担的剧情信息」。用现有栏目逐张写独立text模块，标题为「画面描述｜第 N 张：」，从1起连续编号，即使只有一张。每张写一个能独立出图的可见瞬间，写清人物是谁、位置和朝向、当下姿态、关键物件、景别和光线。同一动作的前后图保持轴线、人物左右位置和光向，除非运镜明确交代变化。",
  "能同框看清的细节放在一张，例如两个人在同一瞬间交接物件。沿叙事顺序逐张核对：观众看完上一张已经知道什么，下一张具体补上哪个动作、反应或结果？已有画面已经交代的内容直接承接。",
  "独立的「视频：」模块用本镜内的秒数写相机起点和终点、机位与景别、跟谁或停在哪、人物何时动、如何从第几张接到第几张、声音或动作何时引出切点。固定机位也要写清为什么停、等到什么再切。时间、运动和声音只写在视频、台词时间或音效栏，逐图描述只写可见画面。",
  "把史料里的事件转成现场的空间、动作、阻力、反应或声音。书页、铅字、翻页、读页码、文献影印和图注只留在「出处与创作处理」。只有作者本轮明确要求某件文献出镜，或作者明确把文献本身定为影片主体，才让它进入画面和运镜。史实、由史实支持的视觉复原与创作处理分开写，不虚构具体人物做过的事或说过的话。",
].join("\n");

function conversionPrompt(target: ManuscriptKind, sourceKind: ManuscriptKind, intent: CreationIntent, request: string, conversation: FilmInput["conversation"] | undefined, chapters: ManuscriptContent[], emotion?: ReturnType<typeof storyboardEmotionBrief>, sources?: string) {
  if (chapters.reduce((sum, c) => sum + c.blocks.body.length, 0) > 100000)
    throw bad("请将超过10万字的内容拆成较短作品再转换");
  const fullRewrite = target === "storyboard" && requestsWholeStoryboardRewrite(request, sourceKind === "storyboard");
  const source = conversionSource(chapters).map(chapter => {
    if (target !== "storyboard") return chapter;
    const sourceNotes = new Set<string>();
    const modules = chapter.modules.filter(module => {
      if (!/^[^\n]+（(?:资料摘录|本机识字|待核对)）：/u.test(module)) return true;
      sourceNotes.add(module);
      return false;
    });
    return sourceNotes.size ? { ...chapter, modules, 史料依据: [...sourceNotes] } : chapter;
  });
  return {
    systemPrompt: [
      "你是创作编辑。根据本故事的用途、观众、平台和最新要求改编。原文作为素材，保留事实；助手建议和待确认字段不能当作作者要求。",
      ...(sources ? [storySourceReferenceRule] : []),
      target === "storyboard"
        ? shotFormatGuide + (useScenesForDraft(request, conversation, chapters)
            ? " 本版已要求分场：使用scene作场标题，场内shot的parent指向所属scene。" : " 本版只按连续镜号写，禁止场号、场标题和scene模块；只输出shot和text，shot的parent为null。") + "说明和素材放在所属shot内。"
        : "文字版用heading1/heading2/text组成章、节和正文。",
      ...(target === "storyboard" ? [STORY_VISUAL_NARRATIVE_DIRECTION, filmDirection] : []),
      ...(fullRewrite ? ["作者本轮明确要求整片重写。旧稿用于核对事实、已确认的人物和取舍，重新设计开场、视点、冲突、转折、结尾与各章镜数，保留本轮指定沿用的内容。旧稿素材作为选用项，只将作者指定或本版确有叙事作用的素材引用到新镜头；来源稿和其余素材保留在原处。"] : []),
      "输出JSON {chapters:[{title,modules:[{format,text,parent,media?,dialogue?}]}]}。章节数及顺序与输入一致。parent为本章前序模块的零基下标或null。实际朗读的原句放在独立text模块并标dialogue=true。标题、表演和声画说明均为普通文字。",
      ...(chapters.some(c=>/（(?:资料摘录|本机识字|待核对)）：/u.test(c.blocks.body)) ? ["书页资料用于核对人物与事件。署名和页码留在资料来源里，识字存疑处留待核对。按作者选定的叙述视角写这一刻看见和听见的事。"] : []),
      (fullRewrite ? "每章只引用选用的source.media，" : "每章source.media里的原媒体必须各引用一次，") +
        "使用单独text模块的media下标。其他模块只写正文。不得虚构媒体、产品效果或事实，不把配乐建议当作已有成品。",
    ].join("\n"),
    context: { target, intent, request, conversation, source,
      ...(sources ? { 本故事MEMORY来源摘录: sources } : {}),
      ...(target === "storyboard" && emotion ? { 作品情绪与声画试排建议: emotion } : {}) },
    maxTokens: 12000,
    failureMode: "throw" as const,
  };
}

export async function proposeManuscriptConversion(
  input: ActorInput & {
    id: string;
    sourceId: string;
    target: ManuscriptKind;
    chapterId?: number;
    intent: CreationIntent;
    request: string;
    conversation?: Array<{ role: "user" | "assistant"; content: string }>;
    regenerate?: boolean;
    quoteFingerprint?: string;
  },
  prepared?: { readings: Awaited<ReturnType<typeof manuscriptReadings>>; pictures: Awaited<ReturnType<typeof bookPictureLookup>>; examples?:string }
) {
  let claimed = false;
  let emotion: ReturnType<typeof storyboardEmotionBrief>;
  const draft = await mutateBookWorkflow(input, ({ state, rows, body }) => {
    const existing = state.conversions.find(d => d.id === input.id);
    if (existing) {
      if (
        existing.source.id !== input.sourceId || (existing.entryChapterId !== undefined && existing.entryChapterId !== input.chapterId) ||
        existing.target !== input.target ||
        JSON.stringify(existing.intent) !== JSON.stringify(input.intent) ||
        existing.request !== input.request ||
        JSON.stringify(existing.conversation ?? []) !== JSON.stringify(input.conversation ?? [])
      )
        throw conflict();
      return { result: existing };
    }
    const source = state.versions.find(v => v.id === input.sourceId);
    if (!source || (source.kind === input.target && !input.regenerate))
      throw bad("请选择另一类型的来源版本");
    if (
      manuscriptFingerprint(manuscriptRows(rows, source.kind)) !==
      source.fingerprint
    )
      throw conflict("来源稿有未形成版本的修改，请先保存新版本。");
    if (
      state.conversions.some(
        d =>
          d.status === "generating" && Date.now() - d.createdAt < 15 * 60 * 1000
      )
    )
      throw conflict("已有转换正在处理，请等待结果，避免重复提交。");
    if (state.conversions.length >= 100)
      throw bad("转换记录已达上限，已有草稿保留");
    const live = manuscriptRows(rows, source.kind);
    const chosen = input.regenerate && source.kind === "storyboard" && input.target === "storyboard"
      ? conversionChapters(live, input) : live;
    if (!chosen.length) throw bad("请打开要修改的分镜稿。");
    emotion = manuscriptEmotion(body, chosen);
    const revisedChapters = chosen.length === live.length ? undefined : chosen.map(c => ({ id: c.id, index: live.indexOf(c) }));
    conversionSource(revisedChapters ? revisedChapters.map(c => source.chapters[c.index]) : source.chapters);
    const draft = {
      id: input.id,
      ...(input.chapterId !== undefined ? { entryChapterId: input.chapterId } : {}),
      ...(revisedChapters ? { revisedChapters } : {}),
      target: input.target,
      source: versionReference(source),
      intent: input.intent,
      request: input.request,
      conversation: input.conversation,
      author: input.actor,
      createdAt: Date.now(),
      status: "generating" as const,
      revision: 1,
      sourceFingerprint: source.fingerprint,
      targetFingerprint: manuscriptFingerprint(
        manuscriptRows(rows, input.target)
      ),
    };
    state.conversions.push(draft);
    claimed = true;
    return { result: draft };
  });
  if (!claimed) return draft;
  let live: ReturnType<typeof beginLiveManuscript> | undefined;
  try {
    const { state } = await getBookWorkflow(input),
      source = state.versions.find(v => v.id === input.sourceId)!;
    const original = draft.revisedChapters?.map(c => source.chapters[c.index]) ?? source.chapters;
    const pictures = prepared?.pictures ?? await bookPictureLookup(input.userId,input.storyId);
    const resolved = bookPicturesForConversion(original, pictures.urls);
    const readings = prepared?.readings ?? await manuscriptReadings(input, resolved.map(c => c.blocks.body));
    const selected = pagesAsSources(resolved, readings, input.request);
    const story = await getStoryById(input.storyId, input.userId);
    const showScenes = useScenesForDraft(input.request, input.conversation, selected);
    const examples=prepared?.examples ?? adoptedWritingContext(await readBookAdoptedExamples(input,input.request));
    live = beginLiveManuscript(input, input.id, input.target, { showScenes });
    const response = await runPublishingVideoStoryboardTextCompute({
      onTextDelta: live.append,
      ...conversionPrompt(input.target, source.kind, input.intent, input.request, input.conversation, selected, emotion, writingSources(story?.body,input.request,examples)),
      quoteFingerprint: input.quoteFingerprint,
    });
    const chapters = applyConversion(
      selected,
      input.target,
      response.parsed,
      showScenes,
      !(input.target === "storyboard" && requestsWholeStoryboardRewrite(input.request, source.kind === "storyboard"))
    );
    const saved = await mutateBookWorkflow(input, ({ state }) => {
      const current = state.conversions.find(d => d.id === input.id)!;
      current.chapters = chapters;
      current.status = "review";
      current.revision++;
      return { result: current };
    });
    live.finishChapters(chapters);
    return saved;
  } catch (error) {
    live?.fail();
    const failure = error instanceof z.ZodError
      ? new TRPCError({ code: "BAD_GATEWAY", message: "生成服务返回的稿件结构不完整，本次未建立新版本。原稿与历史已保留。", cause: error })
      : error instanceof TRPCError
        ? error
        : new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "新版本生成未完成，原稿与历史已保留。请先核对任务状态再继续。", cause: error });
    await mutateBookWorkflow(input, ({ state }) => {
      const current = state.conversions.find(d => d.id === input.id)!;
      current.status = "failed";
      current.error = failure.message;
      current.revision++;
      return { result: current };
    });
    throw failure;
  }
}

/** Quotes and writing resolve the same owned photos, including accepted edits. */
async function chatImageText(input: Owner & FilmInput, lookup: Awaited<ReturnType<typeof bookPictureLookup>>) {
  const sources = [...input.conversation.filter(t => t.role === "user").map(t => t.content), input.request];
  const result = new Map<string,string>();
  if (!hasInlineChatImages(input.request)) {
    const wanted = input.request.match(/(?:沿用|继承|复用|用上)(?:我|这次|之前|以前|提供|上传|选过|采用|已有|现有|可用|的|过|好|已经|保存|了|那些|这些|可以用)*([^，。！？、\n]{0,24}?)(?:照片|图片|配图|插画)/u);
    const inherit = wanted || /(?:照片|图片|配图|插画).{0,12}(?:继承|沿用|复用)/u.test(input.request);
    if (/(?:不要|不用|不必|别|无需).{0,12}(?:沿用|继承|复用|照片|图片|配图|插画)/u.test(input.request)) return result;
    if (inherit) {
      const found = await findStoryPictures(input.userId,input.storyId,wanted?.[1]?.trim() || "之前的图片",true);
      const lines = found.filter(p=>/^(?:\/api\/|\/uploads\/|https?:\/\/)/u.test(p.url)).slice(0,4).map(p=>bookImageText(p.url));
      if (lines.length) result.set(input.request,[input.request,...lines].join("\n"));
    }
  }
  if (!sources.some(hasInlineChatImages)) return result;
  for (const text of sources.filter(hasInlineChatImages)) {
    const parts = inlineChatParts(text).map(part => {
      if (!part.imageId) return part.text;
      const image = lookup.byId.get(part.imageId);
      if (!image?.imageUrl || !readBookImage(bookImageText(image.imageUrl))) return "";
      return "\n" + bookImageText(image.imageUrl) + "\n";
    });
    result.set(text, parts.join("").trim());
  }
  return result;
}

/** Resolve the same source and intent for the free quote and the subsequent generation. */
function filmSource(rows: Awaited<ReturnType<typeof listChapters>>, state: BookWorkflowState, input: FilmInput, chatText: Map<string, string>, urls:Map<string,string>) {
  const live = rows.filter(row => !row.blocks.manuscriptArchived);
  if (input.chapterId && !live.some(row => row.id === input.chapterId)) throw conflict("当前书稿已变化，请重新打开后生成。");
  const storyboards = manuscriptRows(live, "storyboard");
  const text = manuscriptRows(live, "text");
  const kind: ManuscriptKind = input.chapterId ? (storyboards.some(row => row.id === input.chapterId) ? "storyboard" : "text")
    : (text.length || !storyboards.length ? "text" : "storyboard");
  const active = kind === "text" ? text : storyboards;
  const current = currentManuscript(state, kind);
  const intent = current?.intent ?? { purpose: "根据这次聊天生成新版本", audience: "待确认", platform: "待确认" };
  const requestedIntent = { ...intent, purpose: input.request.trim().slice(0, 1000) || intent.purpose };
  if (kind === "text" && active.length && chatText.size) {
    const existing = new Set(active.flatMap(c => writingModuleTexts(c.blocks.body,c.blocks.writingStyle).flatMap(line => {
      const image=readBookImage(line);
      return image ? [urls.get(image.url) ?? image.url] : [];
    })));
    const revised = active.map(chapter => {
      let body = chapter.blocks.body;
      const style = chapter.blocks.writingStyle ? [...chapter.blocks.writingStyle] : undefined;
      const blockIds = [...chapter.blocks.blockIds];
      for (const [words, resolved] of chatText) {
        const caption = inlineChatParts(words).filter(p=>!p.imageId).map(p=>p.text).join("").trim();
        const anchored = caption && body.includes(caption);
        const selected = input.chapterId === chapter.id || (!input.chapterId && active.length === 1);
        if (!anchored && !(selected && words === input.request)) continue;
        for (const line of resolved.split("\n")) {
          const image = readBookImage(line);
          if (!image || existing.has(image.url)) continue;
          const texts = writingModuleTexts(body,style);
          const index = anchored ? texts.findIndex(text=>text.includes(caption)) : -1;
          const at = index < 0 ? texts.length : index + 1;
          const idAt = texts.slice(0,at).join("\n").split("\n").filter(t=>t.trim()).length;
          const owner = style?.[at-1];
          style?.splice(at,0,{id:randomUUID(),format:"text",parentId:owner && owner.format !== "text" ? owner.id : owner?.parentId ?? null,collapsed:false});
          texts.splice(at,0,line);
          blockIds.splice(idAt,0,randomUUID());
          body = texts.join("\n");
          existing.add(image.url);
        }
      }
      return body === chapter.blocks.body ? chapter : {...chapter,blocks:{...chapter.blocks,body,blockIds,writingStyle:style}};
    });
    if (revised.some((c,i)=>c!==active[i])) return {kind,chapters:revised,selected:revised,current,intent,requestedIntent,fromChat:true};
  }
  if (active.length) {
    const selected = kind === "storyboard" && (input.target ?? "storyboard") === "storyboard"
      ? conversionChapters(active, input) : active;
    if (!selected.length) throw bad("请打开要修改的分镜稿。");
    return { kind, chapters: active, selected, current, intent, requestedIntent };
  }
  const materialTurns = input.conversation.filter(turn => turn.role === "user" && turn.content.trim() &&
    turn.content.trim() !== input.request.trim() && !needsFilmSubject(turn.content));
  const body = materialTurns.map(turn => chatText.get(turn.content) ?? turn.content).join("\n\n") ||
    (needsFilmSubject(input.request) ? "" : chatText.get(input.request) ?? input.request.trim());
  if (!body || input.target === "text") throw bad("请先打开书稿，或告诉我想拍什么。");
  const material: ManuscriptContent = { title: "聊天原话", layout: null, blocks: {
    body, blockIds: body.split("\n").filter(line => line.trim()).map(() => randomUUID()), manuscriptKind: "text",
    containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [],
  } };
  return { kind, chapters: [material], selected: [material], current, intent, requestedIntent, fromChat: true };
}

function manuscriptEmotion(body: unknown, chapters: ManuscriptContent[]) {
  const single = chapters.length === 1 ? chapters[0] : undefined;
  const chapterId = single && "id" in single && typeof single.id === "number" ? String(single.id) : undefined;
  return storyboardEmotionBrief(storyEmotion(body, { chapterId, shotId: single?.blocks.shotTextOrigin?.shotId }));
}

function filmPageReadings(input: Owner, rows: Awaited<ReturnType<typeof listChapters>>, extra: string[]) {
  const originals = rows.filter(c => !c.blocks.manuscriptArchived && !isSeparateStoryboard(c.blocks)).map(c => c.blocks.body);
  return manuscriptReadings(input, [...originals, ...extra]);
}

export async function quoteFilmManuscript(input: Owner & FilmInput) {
  const story = await getStoryById(input.storyId, input.userId);
  if (!story) throw new TRPCError({ code: "NOT_FOUND", message: "故事不存在" });
  const rows = await listChapters(input.storyId, input.userId, "all");
  const examples=adoptedWritingContext(await readBookAdoptedExamples(input,input.request));
  if (input.trialBase) {
    const basis = readingBasis(readBookWorkflow((story.body as Record<string, unknown>)?.bookWorkflow), rows, input.trialBase);
    await filmPageReadings(input, rows, basis.chapters.map(c => c.blocks.body));
    const latest = await getStoryById(input.storyId, input.userId);
    const editor=trialEditor(basis.chapters,input.request,input.conversation,basis.parent, manuscriptEmotion(story.body, basis.chapters), writingSources(latest?.body,input.request,examples));
    return editor.freeQuote ?? quoteStoryboardCompute(editor.prompt);
  }
  const pictures=await bookPictureLookup(input.userId,input.storyId);
  const source = filmSource(rows,
    readBookWorkflow((story.body as Record<string, unknown>)?.bookWorkflow), input, await chatImageText(input,pictures),pictures.urls);
  const resolved=bookPicturesForConversion(source.selected,pictures.urls);
  const readings = await filmPageReadings(input, rows, resolved.map(c => c.blocks.body));
  const selected = pagesAsSources(resolved, readings, input.request);
  const latest = await getStoryById(input.storyId, input.userId);
  return quoteStoryboardCompute(conversionPrompt(input.target ?? "storyboard", source.kind, source.requestedIntent, input.request, input.conversation, selected, manuscriptEmotion(story.body, source.selected), writingSources(latest?.body,input.request,examples)));
}

export async function generateFilmManuscript(input: ActorInput & FilmInput & { id: string }) {
  if (input.trialBase) return writeReadingTrial(input, input.trialBase);
  const workflow = await getBookWorkflow(input);
  const previous = workflow.state.conversions.find(draft => draft.id === input.id);
  if (previous) {
    if ((previous.entryChapterId !== undefined && previous.entryChapterId !== input.chapterId) || previous.target !== (input.target ?? "storyboard") || previous.request !== input.request || JSON.stringify(previous.conversation ?? []) !== JSON.stringify(input.conversation)) throw conflict();
    return previous;
  }
  const pictures=await bookPictureLookup(input.userId,input.storyId);
  const chatText = await chatImageText(input,pictures);
  const active = await listChapters(input.storyId,input.userId,"all");
  const examples=adoptedWritingContext(await readBookAdoptedExamples(input,input.request));
  const readings = await filmPageReadings(input, active, [...bookPicturesForConversion(active.filter(c=>!c.blocks.manuscriptArchived),pictures.urls).map(c=>c.blocks.body),...chatText.values()]);
  const source = await mutateBookWorkflow(input, ({ state, rows, body }) => {
    const { kind, chapters, selected: original, current, requestedIntent, fromChat } = filmSource(rows, state, input, chatText,pictures.urls);
    const selected=pagesAsSources(bookPicturesForConversion(original,pictures.urls),readings,input.request);
    if (input.quoteFingerprint && quoteStoryboardCompute(conversionPrompt(input.target ?? "storyboard", kind, requestedIntent, input.request, input.conversation, selected, manuscriptEmotion(body, selected), writingSources(body,input.request,examples))).fingerprint !== input.quoteFingerprint)
      throw conflict("分镜内容或报价已变化，请重新查看费用。");
    if (!fromChat && current?.fingerprint === manuscriptFingerprint(chapters)) return { result: current };
    const result = appendVersion(state, {
      id: randomUUID(), kind, chapters, actor: input.actor, intent: current?.intent ?? requestedIntent,
      summary: fromChat ? "本次分镜使用的聊天原话" : "生成影片方案前保留的书稿", source: current?.source,
    });
    return { result, ...(fromChat ? { replace: { kind, chapters } } : {}) };
  });
  const intent = { ...source.intent, purpose: input.request.trim().slice(0, 1000) || source.intent.purpose };
  return proposeManuscriptConversion({ ...input, sourceId: source.id, target: input.target ?? "storyboard", intent, regenerate: true }, { readings, pictures, examples });
}
export async function editConversionDraft(
  input: Owner & { actor?: VersionActor } & {
    id: string;
    revision: number;
    texts: string[][];
  }
) {
  return mutateBookWorkflow(input, ({ state }) => {
    const draft = state.conversions.find(d => d.id === input.id);
    if (
      !draft?.chapters ||
      draft.status !== "review" ||
      draft.revision !== input.revision
    )
      throw conflict();
    if (input.texts.length !== draft.chapters.length)
      throw bad("章节数量不匹配");
    draft.chapters = draft.chapters.map((chapter, i) => {
      const oldTexts = writingModuleTexts(
          chapter.blocks.body,
          chapter.blocks.writingStyle
        ),
        texts = input.texts[i];
      if (
        texts.length !== oldTexts.length ||
        texts.some((text, j) =>
          mediaText(oldTexts[j])
            ? text !== oldTexts[j]
            : text.split("\n").some(mediaText)
        )
      )
        throw bad("请保持素材与模块对应关系");
      if (draft.trial) return editTrialTexts(chapter,texts);
      const body = texts.join("\n"),
        style = chapter.blocks.writingStyle!.map((row, j) => ({
          ...row,
          lineCount: texts[j].split("\n").length,
        }));
      if (body.length > 200000 || !validWritingStyle(body, style))
        throw bad("稿件太长或结构不完整");
      return {
        ...chapter,
        blocks: {
          ...chapter.blocks,
          body,
          writingStyle: style,
          blockIds: body
            .split("\n")
            .filter(line => line.trim())
            .map(() => randomUUID()),
        },
      };
    });
    draft.editedBy = input.actor;
    draft.updatedAt = Date.now();
    draft.revision++;
    return { result: draft };
  });
}
export async function adoptManuscriptConversion(
  input: ActorInput & { id: string; revision: number; preserveCurrentFingerprint?: string }
) {
  const before = (await getBookWorkflow(input)).state.conversions.find(d => d.id === input.id);
  return mutateBookWorkflow({ ...input, ...(before?.source.kind === "video" && before.status !== "adopted"
    ? { expectedTimelineVersion: before.source.timelineVersion } : {}) }, ({ state, rows }) => {
    const draft = state.conversions.find(d => d.id === input.id);
    if (draft?.status === "adopted")
      return { result: state.versions.find(v => v.id === draft.adoptedId)! };
    if (
      !draft?.chapters ||
      draft.status !== "review" ||
      draft.revision !== input.revision
    )
      throw conflict();
    const latestFingerprint = manuscriptFingerprint(manuscriptRows(rows, draft.target));
    const preserveCurrent = Boolean(draft.trial && draft.source.kind === "storyboard" &&
      draft.target === "storyboard" &&
      input.preserveCurrentFingerprint === latestFingerprint);
    if (!preserveCurrent && (
      (draft.source.kind !== "video" && manuscriptFingerprint(manuscriptRows(rows, draft.source.kind)) !==
        draft.sourceFingerprint) ||
      manuscriptFingerprint(manuscriptRows(rows, draft.target)) !==
        draft.targetFingerprint
    ))
      throw conflict(
        "转换期间原稿或目标稿已更新，请重新转换；这份方案仍保留。"
      );
    const old = manuscriptRows(rows, draft.target),
      current = currentManuscript(state, draft.target);
    const hasPreviousContent = draft.source.kind!=="video" || old.some(c=>c.blocks.body.trim() || Object.keys(c.blocks.images??{}).length || (c.blocks.illustrations?.length??0)>0 || c.blocks.coverKey || c.blocks.bodyTextureKey || c.layout?.pages.some(p=>p.modules.length));
    if (old.length && hasPreviousContent && current?.fingerprint !== latestFingerprint)
      appendVersion(state, {
        id: randomUUID(),
        kind: draft.target,
        chapters: old,
        intent: current?.intent ?? draft.intent,
        actor: input.actor,
        summary: "转换采用前保留的目标草稿",
      });
    const selectedChanges = draft.revisedChapters?.map((ref, i) => {
      if (old[ref.index]?.id !== ref.id || !draft.chapters?.[i]) throw conflict();
      return [ref.id, draft.chapters[i]] as const;
    });
    const revisions = new Map(selectedChanges);
    const adoptedChapters = selectedChanges ? old.map(c => revisions.get(c.id) ?? c) : draft.chapters;
    const version = appendVersion(state, {
      id: randomUUID(),
      kind: draft.target,
      chapters: adoptedChapters,
      intent: draft.intent,
      actor: input.actor,
      summary:
        draft.request ||
        `按创作目的从${manuscriptLabel(draft.source.kind)} V${draft.source.number}改编`,
      source: draft.source,
      aiAssisted: true,
    });
    version.author = draft.author;
    version.editedBy = draft.editedBy ?? draft.author;
    draft.status = "adopted";
    draft.adoptedId = version.id;
    draft.revision++;
    delete draft.chapters;
    return {
      result: version,
      replace: { kind: draft.target, chapters: adoptedChapters, ...(selectedChanges ? { updatedChapterIds: [...revisions.keys()] } : {}) },
    };
  });
}

type TrialBase = NonNullable<FilmInput["trialBase"]>;
function readingBasis(
  state: BookWorkflowState,
  rows: Awaited<ReturnType<typeof listChapters>>,
  base: TrialBase
) {
  const all = manuscriptRows(rows, "storyboard");
  const fingerprint = manuscriptFingerprint(all);
  const parent =
    base.id === "working"
      ? undefined
      : state.conversions.find(d => d.id === base.id);
  if (base.id !== "working") {
    if (
      !parent?.chapters?.length ||
      parent.target !== "storyboard" ||
      parent.status !== "review" ||
      parent.revision !== base.revision
    )
      throw conflict("所选试稿已更新，请重新打开这一版。");
    return {
      all,
      chapters: parent.chapters,
      parent,
      revisedChapters: parent.revisedChapters,
      fingerprint,
    };
  }
  const chosen = bookProductionChapters(all).filter(
    c => !isSeparateStoryboard(c.blocks)
  );
  if (!chosen.length) throw bad("请先打开一份整片分镜稿。");
  return {
    all,
    chapters: manuscriptContents(chosen),
    parent,
    revisedChapters:
      chosen.length === all.length
        ? undefined
        : chosen.map(c => ({ id: c.id, index: all.indexOf(c) })),
    fingerprint,
  };
}
function createReadingTrial(
  input: ActorInput & { id: string; request: string },
  state: BookWorkflowState,
  basis: ReturnType<typeof readingBasis>,
  trial: NonNullable<ConversionDraft["trial"]>
) {
  if (state.conversions.length >= 100)
    throw bad("转换记录已达上限，已有草稿保留");
  const current = currentManuscript(state, "storyboard");
  const intent = basis.parent?.intent ??
    current?.intent ?? {
      purpose: "分镜文字试读",
      audience: "待确认",
      platform: "待确认",
    };
  const source =
    basis.parent?.source ??
    versionReference(
      current?.fingerprint === basis.fingerprint
        ? current
        : appendVersion(state, {
            ...input,
            id: randomUUID(),
            kind: "storyboard",
            chapters: basis.all,
            intent,
            summary: "试读前的分镜工作稿快照",
          })
    );
  const draft: ConversionDraft = {
    id: input.id,
    target: "storyboard",
    source,
    intent,
    request: input.request,
    trial,
    status: "review",
    author: input.actor,
    createdAt: Date.now(),
    revision: 1,
    revisedChapters: basis.revisedChapters,
    sourceFingerprint: basis.parent?.sourceFingerprint ?? basis.fingerprint,
    targetFingerprint: basis.parent?.targetFingerprint ?? basis.fingerprint,
  };
  state.conversions.push(draft);
  return draft;
}
export async function organizeStoryboardReading(input: ActorInput & { id: string; expectedFingerprint: string }) {
  const label = "按栏目整理的分镜稿";
  return mutateBookWorkflow(input, ({ state, rows }) => {
    const existing = state.conversions.find(d => d.id === input.id);
    if (existing) {
      if (existing.request !== label || existing.trial?.base !== "working" || existing.targetFingerprint !== input.expectedFingerprint) throw conflict();
      return { result: existing };
    }
    const basis = readingBasis(state, rows, { id: "working" });
    if (basis.fingerprint !== input.expectedFingerprint) throw conflict();
    const chapters = basis.chapters.map(organizeChapterCues);
    const draft = createReadingTrial({ ...input, request: label }, state, basis, { base: "working", label });
    draft.chapters = chapters;
    return { result: draft };
  });
}

export async function importStoryboardReading(
  input: ActorInput & {
    id: string;
    expectedFingerprint: string;
    reading: z.infer<typeof trialImport>;
  }
) {
  const importHash = createHash("sha256")
    .update(JSON.stringify(input.reading))
    .digest("hex");
  return mutateBookWorkflow(input, ({ state, rows }) => {
    const existing = state.conversions.find(d => d.id === input.id);
    if (existing) {
      if (
        existing.trial?.base !== "import" ||
        existing.request !== input.reading.label ||
        existing.trial.importHash !== importHash
      )
        throw conflict();
      return { result: existing };
    }
    const basis = readingBasis(state, rows, { id: "working" });
    if (basis.fingerprint !== input.expectedFingerprint) throw conflict();
    if (basis.chapters.length !== 1) throw bad("请选择单章整片稿导入。");
    const chapter = importedReading(basis.chapters[0], input.reading);
    const draft = createReadingTrial(
      { ...input, request: input.reading.label },
      state,
      basis,
      {
        base: "import",
        importHash,
        label: input.reading.label,
        sourceLabel: input.reading.sourceLabel,
        notes: input.reading.notes,
      }
    );
    draft.chapters = [chapter];
    return { result: draft };
  });
}
async function writeReadingTrial(
  input: ActorInput & FilmInput & { id: string },
  base: TrialBase
) {
  if ((input.target ?? "storyboard") !== "storyboard")
    throw bad("请选择分镜版。");
  const examples=adoptedWritingContext(await readBookAdoptedExamples(input,input.request));
  const claim = await mutateBookWorkflow<{
    draft: ConversionDraft;
    editor?: ReturnType<typeof trialEditor>;
  }>(input, ({ state, rows, body }) => {
    const existing = state.conversions.find(d => d.id === input.id);
    if (existing) {
      if (
        existing.trial?.base !== base.id ||
        existing.trial?.baseRevision !== base.revision ||
        existing.request !== input.request ||
        JSON.stringify(existing.conversation) !==
          JSON.stringify(input.conversation)
      )
        throw conflict();
      return { result: { draft: existing, editor: undefined } };
    }
    if (
      state.conversions.some(
        d => d.status === "generating" && Date.now() - d.createdAt < 15 * 60_000
      )
    )
      throw conflict("已有试稿正在写，请等它完成。");
    const basis = readingBasis(state, rows, base);
    const editor = trialEditor(
      basis.chapters,
      input.request,
      input.conversation,
      basis.parent,
      manuscriptEmotion(body, basis.chapters),
      writingSources(body,input.request,examples)
    );
    if (
      !input.quoteFingerprint ||
      (editor.freeQuote ?? quoteStoryboardCompute(editor.prompt))
        .fingerprint !== input.quoteFingerprint
    )
      throw conflict("试稿或报价已变化，请重新报价。");
    const draft = createReadingTrial(input, state, basis, {
      label: namedTrialLabel(input.request) || input.request.slice(0, 60),
      base: base.id,
      baseRevision: base.revision,
      notes: basis.parent?.trial?.notes,
      sourceLabel: basis.parent?.trial?.sourceLabel,
    });
    draft.status = "generating";
    draft.conversation = input.conversation;
    return { result: { draft, editor } };
  });
  if (!claim.editor) return claim.draft;
  const live = beginLiveManuscript(input, input.id, "storyboard");
  try {
    const changes =
      claim.editor.exact ??
      (
        await runPublishingVideoStoryboardTextCompute({
          ...claim.editor.prompt,
          quoteFingerprint: input.quoteFingerprint,
          onTextDelta: live.append,
        })
      ).parsed;
    const result = claim.editor.apply(changes);
    const saved = await mutateBookWorkflow(input, ({ state }) => {
      const d = state.conversions.find(d => d.id === input.id)!;
      d.chapters = result.chapters;
      d.trial!.changedShots = result.changedShots;
      d.status = "review";
      d.revision++;
      return { result: d };
    });
    live.finishChapters(result.chapters);
    return saved;
  } catch (error) {
    live.fail();
    const message =
      error instanceof z.ZodError
        ? "生成的修改无法对应镜头，原稿已保留。"
        : error instanceof Error
          ? error.message
          : "文字试改未完成";
    await mutateBookWorkflow(input, ({ state }) => {
      const d = state.conversions.find(d => d.id === input.id)!;
      d.status = "failed";
      d.error = message;
      d.revision++;
      return { result: d };
    });
    throw new TRPCError({ code: "BAD_GATEWAY", message });
  }
}
