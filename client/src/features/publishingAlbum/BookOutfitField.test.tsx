import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import {
  bookAppearanceDraft,
  type BookCharacter,
} from "@shared/bookCharacters";
import { inlineImageToken } from "@shared/inlineChatImages";

const m = vi.hoisted(() => ({
  state: [] as any[],
  cursor: 0,
  recognize: vi.fn(),
  upload: vi.fn(),
}));
vi.mock("react", async original => ({
  ...(await original<typeof import("react")>()),
  useEffect: () => {},
  useMemo: (fn: () => unknown) => fn(),
  useRef: (initial: unknown) => {
    const index = m.cursor++;
    return (m.state[index] ??= { current: initial });
  },
  useState: (initial: unknown) => {
    const index = m.cursor++;
    return [
      m.state[index] ?? initial,
      (value: unknown) => {
        m.state[index] = value;
      },
    ];
  },
}));
vi.mock("@/features/uiLanguage/UiLanguage", async original => {
  const actual = await original<typeof import("@/features/uiLanguage/UiLanguage")>();
  return {...actual,useUiText:()=>(key:string,values?:number[])=>actual.translateUi("zh",key,values)};
});
vi.mock("../creationEditor/CreationEditorContext", () => ({
  useOptionalCreationEditor: () => null,
}));
vi.mock("../creationEditor/views/WarehouseShotGroups", () => ({
  useWarehouseShotGroups: () => ({
    groups: [
      {
        items: [
          {
            key: "image:37",
            id: 37,
            kind: "image",
            ready: true,
            url: "/coat.png",
          },
        ],
      },
    ],
  }),
  warehouseMediaName: () => "未归类 · 图片 V12",
}));
vi.mock("../storyAgent/views/InlineChatComposer", () => ({
  InlineChatComposer: "inline-editor",
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      client:{creationAgent:{importStoryMaterial:{mutate:m.upload}}},
      storyAgent:{storyMaterialState:{invalidate:vi.fn()},storyImages:{invalidate:vi.fn()}},
    }),
    storyAgent: {
      storyMaterialState: {
        useQuery: () => ({ data: { visualAssets: { assets: [] } } }),
      },
    },
    visualAssets: {
      describeBookOutfit: { useMutation: () => ({ mutateAsync: m.recognize }) },
    },
  },
}));
import { BookOutfitField } from "./BookOutfitField";
vi.mock("./bookImageImport", async original => ({
  ...(await original<typeof import("./bookImageImport")>()),
  prepareBookImage: async (file:File) => ({fileName:file.name,mimeType:file.type,fileBase64:"fixture"}),
}));
function nodes(n: any): any[] {
  return !n || typeof n !== "object"
    ? []
    : Array.isArray(n)
      ? n.flatMap(nodes)
      : [n, ...nodes(n.props?.children)];
}
beforeEach(() => {
  m.state = [];
  m.cursor = 0;
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
});
it.each([false, true])(
  "inserts the chosen warehouse image in the appearance and ignores removed references (remove=%s)",
  async remove => {
    let person: Pick<BookCharacter, "oneLiner" | "outfitReference"> = {
      oneLiner: "新人物",
    };
    let finish!: (value: { imageId: number; outfit: string }) => void;
    m.recognize.mockReturnValue(
      new Promise(resolve => {
        finish = resolve;
      })
    );
    function render() {
      m.cursor = 0;
      const tree = nodes(
        BookOutfitField({
          storyId: 15,
          person,
          onImporting: vi.fn(),
          onChange: next => {
            person = next;
          },
        })
      );
      const field = tree.find(node => node.type === "inline-editor");
      m.state[0].current = {
        insert: (image: { imageId: number }) => {
          field.props.onChange("新" + inlineImageToken(image.imageId) + "人物");
          return true;
        },
      };
      return tree;
    }
    const click = (label: string) =>
      render()
        .find(
          n =>
            n.type === "button" &&
            (n.props.children === label || n.props["aria-label"] === label)
        )
        .props.onClick();
    click("从仓库选装束");
    click("未归类 · 图片 V12 · #37");
    expect(m.recognize).toHaveBeenCalledWith({ storyId: 15, imageId: 37 });
    expect(bookAppearanceDraft(person)).toBe(
      "新" + inlineImageToken(37) + "人物"
    );
    if (remove) click("移除参考");
    finish({ imageId: 37, outfit: "褐布短衫" });
    await Promise.resolve();
    if (remove) {
      expect(
        render().some(
          n => n.type === "button" && n.props.children === "填入外观"
        )
      ).toBe(false);
      expect(person.oneLiner).toBe("新人物");
      expect(person.outfitReference).toBeNull();
    } else {
      click("填入外观");
      expect(person.oneLiner).toBe("新 褐布短衫 人物");
      expect(person.outfitReference).toEqual({ imageId: 37, offset: 1 });
    }
  }
);

it.each(["recognized","unrecognized","replaced","skipped"])("imports an external outfit without gating edits (%s)", async outcome => {
  let person:Pick<BookCharacter,"oneLiner"|"outfitReference"> = {oneLiner:"作者描述"};
  let importing = false;
  function draw() {
    m.cursor = 0;
    return nodes(BookOutfitField({storyId:21, person, importing, onImporting:value=>{importing=value;},
      onChange:value=>{person=value;}}));
  }
  let uploaded!: (value:unknown) => void;
  m.upload.mockReturnValue(new Promise(resolve=>{uploaded=resolve;}));
  let recognized!: (value:unknown) => void, failed!: () => void;
  m.recognize.mockReturnValue(new Promise((resolve,reject)=>{recognized=resolve;failed=()=>reject(new Error("无结果"));}));
  const file = new File(["test"],"外衣.png",{type:"image/png"});
  const tree=draw();
  tree.find(n=>n.type==="input" && n.props.type==="file").props.onChange({currentTarget:{files:[file],value:"coat.png"}});
  await vi.waitFor(()=>expect(m.upload).toHaveBeenCalledWith({storyId:21,fileName:"外衣.png",mimeType:"image/png",fileBase64:"fixture"}));
  const field=()=>draw().find(n=>n.type==="inline-editor");
  field().props.onChange("上传时写的外观");
  if (outcome==="skipped") draw().find(n=>n.props.children==="跳过导入").props.onClick();
  draw();
  uploaded({status:"ok",kind:"image",imageId:91,imageUrl:"/test91"});
  await vi.waitFor(()=>expect(importing).toBe(false));
  await Promise.resolve();
  if (outcome==="skipped") {
    expect(person.outfitReference).toBeNull();
    expect(m.recognize).not.toHaveBeenCalled();
    return;
  }
  expect(m.recognize).toHaveBeenCalledWith({storyId:21,imageId:91});
  expect(person.outfitReference?.imageId).toBe(91);
  expect(person.oneLiner).toBe("上传时写的外观");
  const after=outcome==="replaced"?92:91;
  field().props.onChange(inlineImageToken(after)+"识别时仍可修改");
  if (outcome==="unrecognized") failed(); else recognized({imageId:91,outfit:"棉布短衣"});
  await Promise.resolve();
  const actions=draw();
  const accept=actions.find(n=>n.props.children==="填入外观");
  if (outcome==="recognized") {
    accept.props.onClick();
    expect(person.oneLiner).toContain("棉布短衣");
  } else expect(accept).toBeUndefined();
  expect(person.oneLiner).toContain("识别时仍可修改");
  expect(person.outfitReference?.imageId).toBe(after);
});
