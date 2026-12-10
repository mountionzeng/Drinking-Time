import React from "react";
import { beforeEach, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({
  index: 0,
  values: [] as any[],
  submit: vi.fn(),
  refetch: vi.fn(),
  close: vi.fn(),
}));
vi.mock("react", async original => ({
  ...(await original<typeof React>()),
  useEffect: vi.fn(),
  useRef: (value: unknown) => {
    const i = hooks.index++;
    return (hooks.values[i] ??= { current: value });
  },
  useState: (initial: unknown) => {
    const i = hooks.index++;
    if (!(i in hooks.values)) hooks.values[i] = initial;
    return [
      hooks.values[i],
      (v: unknown) => {
        hooks.values[i] = v;
      },
    ];
  },
}));
vi.mock("@/features/uiLanguage/UiLanguage", () => ({ useUiText: () => (s: string) => s }));
vi.mock("@/features/publishingAlbum/bookRenderChat", () => ({ updateBookRenderChat: vi.fn() }));
vi.mock("@/features/storyAgent/spine/storySpine", () => ({
  storySpineStore: { getState: () => ({ accountId: 1, activeStoryId: 2, storyScopeEpoch: 1 }) },
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    storyAgent: {
      bookPictureRetryBasis: { useQuery: () => ({ data: basis, refetch: hooks.refetch }) },
      generateForMobile: { useMutation: () => ({ mutateAsync: hooks.submit }) },
    },
  },
}));
import { WarehouseBookPictureRetry } from "./WarehouseBookPictureRetry";
const basis = {
  aspectRatio: "1:1",
  previousTaskId: "latest",
  legnextAvailable: true,
  description: "画面",
  expectedText: "原文",
  hasOriginalReferences: true,
  references: { characterImageId: 5, sceneReferenceImageIds: [6] },
};
function render() {
  hooks.index = 0;
  const view = WarehouseBookPictureRetry({
    storyId: 2,
    picture: { chapterId: 4, moduleId: "frame" },
    requestId: "clicked",
    label: "test",
    onClose: hooks.close,
  });
  const nodes = (n: any): any[] =>
    React.isValidElement<any>(n) ? [n, ...React.Children.toArray(n.props.children).flatMap(nodes)] : [];
  const all = nodes(view);
  return {
    route: all.find(n => n.type === "select"),
    confirm: all.find(n => n.type === "button" && n.props.children === "确认重新渲染"),
  };
}
beforeEach(() => {
  vi.stubGlobal("React", React);
  hooks.values = [];
  vi.clearAllMocks();
  hooks.refetch.mockResolvedValue({ data: basis });
  hooks.submit.mockResolvedValue({ status: "ok" });
});
it.each([
  ["302", "302-only"],
  ["legnext", "legnext-only"],
  ["gpt", undefined],
])("requires approval and pins the chosen %s route", async (route, gateway) => {
  const initial = render();
  expect(initial.confirm.props.disabled).toBe(true);
  initial.route.props.onChange({ target: { value: route } });
  const { confirm } = render();
  expect(hooks.submit).not.toHaveBeenCalled();
  expect(confirm.props.disabled).toBe(false);
  confirm.props.onClick();
  confirm.props.onClick();
  await vi.waitFor(() => expect(hooks.close).toHaveBeenCalledOnce());
  expect(hooks.submit).toHaveBeenCalledTimes(1);
  const input = hooks.submit.mock.calls[0][0];
  expect(input).toMatchObject({
    storyId: 2,
    mode: "final",
    autoSelect: false,
    prompt: "画面",
    imageProvider: route === "gpt" ? "gpt-image" : "midjourney",
    moduleTarget: {
      chapterId: 4,
      moduleId: "frame",
      expectedText: "原文",
      previousTaskId: "latest",
      sceneReferenceImageIds: [6],
    },
    costConfirmation: { accepted: true, estimatedCny: route === "gpt" ? 1.43 : 1.08 },
  });
  expect(input.moduleTarget.mjGateways).toBe(gateway);
  if (route === "gpt") expect(input.moduleTarget.gptCharacterImageIds).toEqual([5]);
  else expect(input.moduleTarget.characterImageId).toBe(5);
});
it("requires another review if the slot changes before confirmation", async () => {
  render().route.props.onChange({ target: { value: "302" } });
  hooks.refetch.mockResolvedValue({ data: { ...basis, previousTaskId: "newer" } });
  render().confirm.props.onClick();
  await vi.waitFor(() => expect(hooks.values).toContain("图位或原单状态已更新，请核对后再提交。"));
  expect(hooks.submit).not.toHaveBeenCalled();
});
