import { describe, expect, it } from "vitest";

import { mergeStaleStoryBody, prepareStoryBody } from "./storySync";

it("keeps the confirmed identity when a manuscript editor saves a pre-review roster", () => {
  const confirmed = {name:"云岫", role:"司灯",oneLiner:"铜扣短衣",confirmedAt:30};
  const server = {characters:[confirmed], shots:[]};
  for (const characters of [undefined, [], [{name:"云岫",oneLiner:"旧衣"}]]) {
    expect(prepareStoryBody({characters},3,server).characters).toContainEqual(confirmed);
    expect(mergeStaleStoryBody(server,{characters},3).characters).toContainEqual(confirmed);
  }
});

it("does not accept forged manuscript/video version history from generic browser saves", () => {
  const bookWorkflow = { schemaVersion: 1, versions: [{ author: { userId: 1 } }] };
  const videoWorkflow = { schemaVersion: 1, versions: [{ id: "saved-video" }] };
  const server = { _revision: 2, shots: [], bookWorkflow, videoWorkflow };
  const incoming = { shots: [], bookWorkflow: { versions: [] }, videoWorkflow: { versions: [] } };
  expect(prepareStoryBody(incoming, 3, server)).toMatchObject({ bookWorkflow, videoWorkflow });
  expect(mergeStaleStoryBody(server, incoming, 3)).toMatchObject({ bookWorkflow, videoWorkflow });
  expect(prepareStoryBody(incoming, 1, { shots: [] }).bookWorkflow).toBeUndefined();
});

it("keeps aliases and archived profiles authoritative even when an older tab saves its roster", () => {
  const canonical = {name:"伪军",role:"",oneLiner:"",confirmedAt:30,aliases:["守军"]};
  const archived = {name:"旧人物",confirmedAt:10,bookArchived:true};
  const server = {characters:[canonical,archived], shots:[]};
  const incoming = {characters:[{name:"守军"},{name:"伪军",aliases:[]},{name:"旧人物",bookArchived:false}],shots:[]};
  for (const result of [prepareStoryBody(incoming,3,server),mergeStaleStoryBody(server,incoming,3)]) {
    expect(result.characters).not.toContainEqual(expect.objectContaining({name:"守军"}));
    expect(result.characters).toContainEqual(expect.objectContaining(canonical));
    expect(result.characters).toContainEqual(expect.objectContaining(archived));
  }
});

it("preserves server text history during a stale browser save without accepting forged history", () => {
  const textDraftHistory = { revision: 2, versions: [{ id: "paid-generation", status: "ready" }] };
  const server = { _revision: 3, shots: [], textDraftHistory };
  const incoming = { _revision: 1, shots: [], textDraftHistory: { revision: 0, versions: [] } };
  expect(mergeStaleStoryBody(server, incoming, 4).textDraftHistory).toEqual(textDraftHistory);
  expect(mergeStaleStoryBody({ shots: [] }, incoming, 1).textDraftHistory).toBeUndefined();
});

describe("storySync publishing preservation", () => {
  it("keeps inherited source material across both normal and stale saves", () => {
    const inheritedStoryContext = { snapshot: { title: "原作者的故事" }, importedAt: 1 };
    const server = { _revision: 1, inheritedStoryContext, cards: [], shots: [], messages: [] };
    const incoming = { shots: [], inheritedStoryContext: { snapshot: "forged" } };
    expect(prepareStoryBody(incoming, 2, server).inheritedStoryContext).toEqual(inheritedStoryContext);
    expect(mergeStaleStoryBody(server, incoming, 2).inheritedStoryContext).toEqual(inheritedStoryContext);
  });
  const serverPublishing = {
    version: 1,
    revision: 4,
    activePlatform: "x",
    selectedPlatforms: ["xiaohongshu", "x"],
    drafts: {
      x: {
        platform: "x",
        content: { title: "", body: "latest server draft", tags: [] },
      },
    },
  };

  it("preserves the server-owned publishing slice during a current generic save", () => {
    const body = prepareStoryBody(
      {
        cards: [{ id: "new-card" }],
        shots: [],
        publishing: {
          ...serverPublishing,
          revision: 2,
          drafts: {
            x: {
              platform: "x",
              content: { title: "", body: "stale client draft", tags: [] },
            },
          },
        },
      },
      9,
      { cards: [], shots: [], publishing: serverPublishing }
    );

    expect(body.cards).toEqual([{ id: "new-card" }]);
    expect(body.publishing).toEqual(serverPublishing);
  });

  it("preserves publishing during stale conservative merges", () => {
    const body = mergeStaleStoryBody(
      { messages: [], shots: [], publishing: serverPublishing },
      {
        messages: [{ id: "m1", role: "user", content: "new message" }],
        shots: [],
        publishing: { revision: 1 },
      },
      10
    );

    expect(body.messages).toEqual([
      { id: "m1", role: "user", content: "new message" },
    ]);
    expect(body.publishing).toEqual(serverPublishing);
  });

  it("cannot replace a newer version container with a stale generic story body", () => {
    const versionedPublishing = {
      ...serverPublishing,
      canonicalAuthority: "versions",
      activeVersionId: "v2",
      containerRevision: 2,
      versions: [
        {
          versionId: "v1",
          sequence: 1,
          displayName: "V1",
          parentId: null,
          versionRevision: 1,
          core: null,
          drafts: {},
          activePlatform: "x",
          selectedPlatforms: ["x"],
          cover: null,
          coverRounds: [],
          conversationSnapshot: null,
        },
        {
          versionId: "v2",
          sequence: 2,
          displayName: "V2",
          parentId: "v1",
          versionRevision: 2,
          core: null,
          drafts: {},
          activePlatform: "x",
          selectedPlatforms: ["x"],
          cover: null,
          coverRounds: [],
          conversationSnapshot: null,
        },
      ],
      versionOperationReceipts: { "create-v2": "v2" },
    };
    const body = prepareStoryBody(
      {
        cards: [{ id: "new-card" }],
        shots: [],
        publishing: {
          ...versionedPublishing,
          activeVersionId: "v1",
          containerRevision: 1,
          versions: [versionedPublishing.versions[0]],
          versionOperationReceipts: {},
        },
      },
      11,
      { cards: [], shots: [], publishing: versionedPublishing }
    );

    expect(body.cards).toEqual([{ id: "new-card" }]);
    expect(body.publishing).toEqual(versionedPublishing);
    expect((body.publishing as typeof versionedPublishing).canonicalAuthority).toBe("versions");
    expect((body.publishing as typeof versionedPublishing).versionOperationReceipts).toEqual({ "create-v2": "v2" });
  });
});
