import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { BookCharacterPortrait } from "./BookCharacterPortrait";

const mock = vi.hoisted(() => ({
  read: vi.fn(), generate: vi.fn(), quote: vi.fn(), reset: vi.fn(), materials: vi.fn(), select: vi.fn(),
  utils: vi.fn(), states: [] as any[], index: 0, plan: undefined as object | undefined,
}));
vi.mock("react", async original => ({
  ...(await original<typeof import("react")>()),
  useEffect: () => {},
  useRef: (value:unknown) => mock.states[mock.index++] ??= {current:value},
  useState: (initial:unknown) => {
    const i=mock.index++;
    return [mock.states[i] ?? initial, (v:unknown) => {mock.states[i]=v;}];
  },
}));
vi.mock("@/features/uiLanguage/UiLanguage", async original => {
  const actual = await original<typeof import("@/features/uiLanguage/UiLanguage")>();
  return {...actual, useUiText:()=>(s:string,values?:string[])=>actual.translateUi("zh",s,values)};
});
vi.mock("./bookProductionChat", () => ({ bookActionReceipt: () => vi.fn() }));
vi.mock("@/lib/trpc", () => {
  const mutation = { useMutation: () => ({ mutate: mock.generate }) };
  return {
    trpc: {
      useUtils: mock.utils,
      storyAgent: {storyMaterialState:{useQuery:mock.materials}},
      visualAssets: {
        characterPortrait: { useQuery: mock.read },
        quoteCharacterPortrait: {useMutation:()=>({mutateAsync:mock.quote,reset:mock.reset,data:mock.plan})},
        generateCharacterPortrait: mutation,
        selectCharacterPortrait: {useMutation:mock.select},
        refreshCharacterPortrait: mutation,
      },
    },
  };
});
const render = (needsSave = false) =>
  renderToStaticMarkup(<BookCharacterPortrait storyId={42} name="林舟" confirmed={!needsSave}
    needsSave={needsSave} importing={false} castInputs="basis" saveSelection={vi.fn()} onChangeIdentity={vi.fn()} />);
beforeEach(() => {
  vi.resetAllMocks();
  mock.states=[]; mock.index=0; mock.plan=undefined;
  mock.utils.mockReturnValue({});
  mock.select.mockReturnValue({mutate:vi.fn()});
  mock.materials.mockReturnValue({data:undefined});
  mock.reset.mockImplementation(()=>{mock.plan=undefined;});
});
it("opens the existing character's warehouse before offering to generate", () => {
  mock.read.mockReturnValue({ data: { status: "idle", candidates: [] } });
  expect(render()).toContain("查看「林舟」渲染报价");
  expect(mock.read).toHaveBeenCalledWith({ storyId: 42, name: "林舟" }, {enabled:true});
  mock.read.mockReturnValue({data:undefined});
  expect(render(true)).toContain("保存所选人物并查看「林舟」渲染报价");
  mock.read.mockReturnValue({ data: { status: "submitted", hasReceipt: true, candidates: [] } });
  expect(render()).toContain("查询原单");
  expect(render()).not.toContain("渲染报价");
  expect(mock.generate).not.toHaveBeenCalled();
});
it("applies the saved portrait version to the book cache without waiting for a refetch or an open dialog", async () => {
  const person = {id:"person",portraitVersionId:"old",versions:[{id:"old"},{id:"new"}]};
  const other = {id:"other",portraitVersionId:"unrelated",versions:[]};
  const warehouseImages = [{id:21},{id:22}];
  let material = {visualAssets:{assets:[person,other]},warehouseImages};
  const materialCache = {
    cancel:vi.fn(async()=>{}),
    setData:vi.fn((_scope, update) => {material=update(material);}),
    invalidate:vi.fn(async()=>{}),
  };
  const portraitCache = {setData:vi.fn()};
  const renderBasis = {invalidate:vi.fn()};
  const candidates = [{versionId:"old",imageId:21,imageUrl:"/old.png"},{versionId:"new",imageId:22,imageUrl:"/new.png"}];
  mock.utils.mockReturnValue({
    storyAgent:{storyMaterialState:materialCache,bookModuleVisualBasis:renderBasis},
    visualAssets:{characterPortrait:portraitCache,read:{invalidate:vi.fn()}},
  });
  mock.read.mockReturnValue({data:{status:"succeeded",selected:"old",candidates}});
  render();
  const saved = {status:"succeeded",selected:"new",assetId:"person",candidates};
  await mock.select.mock.calls[0][0].onSuccess(saved);
  expect(portraitCache.setData).toHaveBeenCalledWith({storyId:42,name:"林舟"},saved);
  const [cancel] = materialCache.cancel.mock.invocationCallOrder;
  const [publish] = materialCache.setData.mock.invocationCallOrder;
  const [invalidate] = materialCache.invalidate.mock.invocationCallOrder;
  expect(cancel).toBeLessThan(publish);
  expect(publish).toBeLessThan(invalidate);
  expect(material.visualAssets.assets).toEqual([{...person,portraitVersionId:"new"},other]);
  expect(material.warehouseImages).toBe(warehouseImages);
  expect(renderBasis.invalidate).toHaveBeenCalledWith({storyId:42});
});
it("saves once before quoting, keeps retries free, and invalidates a quote on edits", async () => {
  let needsSave=true, castInputs="外观 #81", identityImageId: number | undefined;
  const saveSelection=vi.fn(async()=>{needsSave=false; return true;});
  mock.read.mockReturnValue({data:{status:"idle",candidates:[]}});
  mock.quote.mockImplementation(async()=>{mock.plan={quoteId:"current",estimatedCny:1.43,model:"gpt-image-2",outfitImageId:81};});
  function tree() {
    mock.index=0;
    const result=BookCharacterPortrait({storyId:77,name:"舟子",needsSave,confirmed:!needsSave,importing:false,castInputs,saveSelection,identityImageId,
      onChangeIdentity:id=>{identityImageId=id;needsSave=true;}});
    function nodes(n:any):any[] {
      return !n || typeof n !== "object" ? [] : Array.isArray(n) ? n.flatMap(nodes) : [n,...nodes(n.props?.children)];
    }
    return nodes(result);
  }
  const button=(pattern:string)=>tree().find(n=>n.type==="button" && String(n.props.children).includes(pattern));
  saveSelection.mockResolvedValueOnce(false);
  await button("渲染报价").props.onClick();
  expect(mock.quote).not.toHaveBeenCalled();
  mock.quote.mockRejectedValueOnce(new Error("报价暂不可用"));
  await button("渲染报价").props.onClick();
  expect(needsSave).toBe(false);
  expect(button("确认渲染")).toBeUndefined();
  await button("渲染报价").props.onClick();
  expect(button("确认渲染")).toBeTruthy();
  expect(saveSelection).toHaveBeenCalledTimes(2);
  expect(mock.generate).not.toHaveBeenCalled();
  castInputs="外观 #82"; needsSave=true;
  expect(button("确认渲染")).toBeUndefined();
  await button("渲染报价").props.onClick();
  tree().find(n=>n.type==="input").props.onChange({target:{value:"侧脸"}});
  expect(button("确认渲染")).toBeUndefined();
  await button("渲染报价").props.onClick();
  expect(mock.quote).toHaveBeenLastCalledWith({storyId:77,name:"舟子",direction:"侧脸"});
  tree().find(n=>n.type==="details").props.onToggle({currentTarget:{open:true}});
  mock.materials.mockReturnValue({data:{warehouseImages:[
    {storyId:77,id:33,imageUrl:"/33.png",prompt:"原照"},
    {storyId:78,id:44,imageUrl:"/44.png",prompt:"别的故事"},
  ]}});
  expect(tree().filter(n=>n.type==="option").map(n=>n.props.value)).toEqual(["",33]);
  tree().find(n=>n.type==="select").props.onChange({target:{value:"33"}});
  expect(button("确认渲染")).toBeUndefined();
  await button("渲染报价").props.onClick();
  expect(mock.quote).toHaveBeenLastCalledWith({storyId:77,name:"舟子",direction:"侧脸",identityImageId:33});
  button("确认渲染").props.onClick();
  expect(mock.generate).toHaveBeenCalledTimes(1);
  expect(mock.generate.mock.calls[0][0]).toEqual({storyId:77,name:"舟子",direction:"侧脸",identityImageId:33,quoteId:"current",shareStyleThumbnail:false});
});
it("shows a separate thumbnail and adoption action for every candidate and identifies the chosen face", () => {
  mock.read.mockReturnValue({
    data: {
      status: "succeeded",
      selected: "v2",
      candidates: [1, 2, 3, 4].map(i => ({ versionId: "v" + i, imageId: i, imageUrl: "/img/" + i })),
    },
  });
  const html = render();
  expect(html.match(/<img /g)).toHaveLength(4);
  expect(html).toContain("已采用 #2");
  expect(html).toContain("采用 #4");
  expect(html).not.toContain("确认渲染");
});
