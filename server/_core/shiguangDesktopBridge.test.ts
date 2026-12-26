import express from "express";
import { createServer } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  bridgeSignature,
  canonicalJson,
  createShiguangDesktopBridgeRouter,
  parseShiguangStorySnapshot,
} from "./shiguangDesktopBridge";

const secret = "test-shiguang-desktop-secret-at-least-32";
const subject = `shiguang:${"a".repeat(64)}`;
const story = {
  sourceKey: "story:外婆的厨房",
  sourceRevision: "0123456789abcdef",
  title: "外婆的厨房",
  updatedAt: "2026-09-14T10:00:00.000Z",
  memories: [{ id: "memory-1", text: "厨房里总有热气。", createdAt: "2026-09-13T10:00:00.000Z", people: ["外婆"] }],
};

const servers: ReturnType<typeof createServer>[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => server.close(() => resolve()))));
});

async function post(
  overrides: Partial<Parameters<typeof createShiguangDesktopBridgeRouter>[0]> = {},
  body: unknown = { subject, story },
  nonce = "nonce_for_desktop_transfer"
) {
  const app = express();
  const deps = {
    enabled: true,
    secret,
    ready: vi.fn(async () => true),
    allow: vi.fn(async () => true),
    claimNonce: vi.fn(async () => true),
    storyAccessReady: vi.fn(() => true),
    resolve: vi.fn(async () => 17),
    importStory: vi.fn(async () => ({ storyId: 31, created: true })),
    bindStoryAccess: vi.fn(async () => ({ id: 42 })),
    issuePairing: vi.fn(async () => ({ outcome: "issued" as const, code: "ABC234", expiresAt: new Date("2026-09-14T10:05:00.000Z") })),
    now: () => 1_800_000_000_000,
    ...overrides,
  };
  app.use("/api/shiguang", createShiguangDesktopBridgeRouter(deps));
  const server = createServer(app);
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing test address");
  const path = "/desktop/pair/issue";
  const timestamp = String(deps.now());
  const response = await fetch(`http://127.0.0.1:${address.port}/api/shiguang${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-shiguang-timestamp": timestamp,
      "x-shiguang-nonce": nonce,
      "x-shiguang-signature": bridgeSignature(secret, path, timestamp, nonce, body),
    },
    body: JSON.stringify(body),
  });
  return { response, deps };
}

describe("拾光家忆故事进入电脑", () => {
  it("把可信微信主体的故事导入同一账号后签发一次性电脑码", async () => {
    const { response, deps } = await post();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ code: "ABC234", expiresAt: "2026-09-14T10:05:00.000Z", storyId: 31, imported: true });
    expect(deps.resolve).toHaveBeenCalledWith(subject);
    expect(deps.importStory).toHaveBeenCalledWith(17, story);
    expect(deps.issuePairing).toHaveBeenCalledWith(17);
  });

  it("绑定手机明确选择的权威故事，不导入正文快照", async () => {
    const storyAccess={grantId:`desktop-grant-${"b".repeat(64)}`,familyId:"family_owner",storyId:"story-summer",
      revisionId:"revision-current",version:7,title:"那年的夏天"};
    const {response,deps}=await post({}, {subject,storyAccess});
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({code:"ABC234",expiresAt:"2026-09-14T10:05:00.000Z",storyAccessId:42,bound:true});
    expect(deps.resolve).toHaveBeenCalledWith(subject);expect(deps.bindStoryAccess).toHaveBeenCalledWith(17,storyAccess);
    expect(deps.importStory).not.toHaveBeenCalled();
  });

  it("权威读取侧没有完整启用时不持久化故事绑定，但旧快照入口不受影响",async()=>{
    const storyAccess={grantId:`desktop-grant-${"b".repeat(64)}`,familyId:"family_owner",storyId:"story-summer",
      revisionId:"revision-current",version:7,title:"那年的夏天"};
    const blocked=await post({storyAccessReady:()=>false},{subject,storyAccess});expect(blocked.response.status).toBe(503);
    expect(blocked.deps.resolve).not.toHaveBeenCalled();expect(blocked.deps.bindStoryAccess).not.toHaveBeenCalled();
    const legacy=await post({storyAccessReady:()=>false},{subject,story});expect(legacy.response.status).toBe(200);
  });

  it("拒绝同时提交快照和权威故事绑定",async()=>{
    const storyAccess={grantId:`desktop-grant-${"b".repeat(64)}`,familyId:"family_owner",storyId:"story-summer",
      revisionId:"revision-current",version:7,title:"那年的夏天"};
    const {response,deps}=await post({}, {subject,story,storyAccess});expect(response.status).toBe(400);
    expect(deps.resolve).not.toHaveBeenCalled();
  });

  it("另一种载荷即使损坏也不能降级为单一载荷",async()=>{
    const storyAccess={grantId:`desktop-grant-${"b".repeat(64)}`,familyId:"family_owner",storyId:"story-summer",
      revisionId:"revision-current",version:7,title:"那年的夏天"};
    const snapshotWithBrokenAccess=await post({}, {subject,story,storyAccess:{bad:true}});
    expect(snapshotWithBrokenAccess.response.status).toBe(400);
    expect(snapshotWithBrokenAccess.deps.resolve).not.toHaveBeenCalled();
    const accessWithBrokenSnapshot=await post({}, {subject,story:{bad:true},storyAccess});
    expect(accessWithBrokenSnapshot.response.status).toBe(400);
    expect(accessWithBrokenSnapshot.deps.resolve).not.toHaveBeenCalled();
  });

  it("拒绝客户端伪造主体格式或损坏的故事快照", async () => {
    const { response, deps } = await post({}, { subject: "wechat:forged", story: { ...story, memories: "all" } });
    expect(response.status).toBe(400);
    expect(deps.resolve).not.toHaveBeenCalled();
  });

  it("签名错误和关闭开关都失败关闭", async () => {
    const disabled = await post({ enabled: false });
    expect(disabled.response.status).toBe(503);
    const unsigned = await post({ secret: "different-secret-with-at-least-32-characters" });
    expect(unsigned.response.status).toBe(401);
  });

  it("两个服务实例共享持久 nonce 领取，重放不能再次签发登录码",async()=>{
    const claimed=new Set<string>(),claimNonce=vi.fn(async(timestamp:string,nonce:string)=>{const key=`${timestamp}:${nonce}`;if(claimed.has(key))return false;claimed.add(key);return true;});
    const first=await post({claimNonce});expect(first.response.status).toBe(200);
    const replay=await post({claimNonce});expect(replay.response.status).toBe(401);
    expect(replay.deps.resolve).not.toHaveBeenCalled();expect(claimNonce).toHaveBeenCalledTimes(2);
  });

  it("只接受有界且可解析的快照", () => {
    expect(parseShiguangStorySnapshot(story)).toEqual(story);
    expect(parseShiguangStorySnapshot({ ...story, title: "" })).toBeNull();
    expect(parseShiguangStorySnapshot({ ...story, memories: [{ ...story.memories[0], text: "甲".repeat(2_001) }] })).toBeNull();
  });

  it("签名序列化与 JSON 传输一样忽略对象里的 undefined", () => {
    expect(canonicalJson({ a: 1, missing: undefined })).toBe('{"a":1}');
  });
  it("快照可选字段经过 JSON 传输后通过共享验签", async () => {
    const { response } = await post({}, { subject, story: { ...story, manuscript: undefined } });
    expect(response.status).toBe(200);
  });
});

describe("契约 1.6.0 /web-login/confirm", () => {
  async function confirm(deps: Record<string, unknown>, body: unknown, enabled = true, signature?: string) {
    const app = express();
    const base = {
      enabled: true, secret, ready: async () => true, allow: async () => true, claimNonce: async () => true,
      storyAccessReady: () => true, resolve: async () => 1, importStory: async () => ({ storyId: 1, created: true }),
      bindStoryAccess: async () => ({ id: 1 }), issuePairing: async () => ({ outcome: "not_configured" as const }),
      now: () => 1_800_000_000_000, webLogin: { enabled, confirm: vi.fn(async () => ({ outcome: "confirmed" as const })) }, ...deps,
    };
    app.use("/api/shiguang", createShiguangDesktopBridgeRouter(base as never));
    const server = createServer(app);
    servers.push(server);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("addr");
    const path = "/web-login/confirm", timestamp = String(base.now()), nonce = "nonce_for_web_login_confirm";
    const response = await fetch(`http://127.0.0.1:${address.port}/api/shiguang${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-shiguang-timestamp": timestamp, "x-shiguang-nonce": nonce,
        "x-shiguang-signature": signature ?? bridgeSignature(secret, path, timestamp, nonce, body) },
      body: JSON.stringify(body),
    });
    return { response, base };
  }

  it("offers original editing only for QR login and only returns a session to the consenting signed bridge",async()=>{
    const code="A".repeat(28),storySession="c".repeat(64);
    const webLogin={enabled:true,originalEditing:true,confirm:vi.fn(async ({decision}: {decision:string})=>
      decision==="preview" ? {outcome:"preview",clientHint:"Mac",mode:"login"} : {outcome:"confirmed",storySession})};
    const send=async(body:object)=>(await confirm({webLogin},{subject,code,...body})).response;
    expect(await (await send({decision:"preview"})).json()).toMatchObject({originalEditing:true});
    expect(await (await send({decision:"confirm"})).json()).toEqual({outcome:"confirmed"});
    expect((await send({decision:"deny",editOriginals:true})).status).toBe(400);
    expect((await send({decision:"confirm",editOriginals:true,code:"ABC234"})).status).toBe(400);
    expect(await (await send({decision:"confirm",editOriginals:true})).json()).toEqual({outcome:"confirmed",storySession});
  });
  it("开关关闭时返回 503，不调用确认", async () => {
    const { response, base } = await confirm({}, { subject, code: "ABC234", decision: "confirm" }, false);
    expect(response.status).toBe(503);
    expect(base.webLogin.confirm).not.toHaveBeenCalled();
  });

  it("验签通过后只把 subject、code、decision 交给服务", async () => {
    const { response, base } = await confirm({}, { subject, code: "ABC234", decision: "confirm" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: "confirmed" });
    expect(base.webLogin.confirm).toHaveBeenCalledWith({ subject, code: "ABC234", decision: "confirm" });
  });

  it("浏览器伪造的签名不能让 subject 进入确认，验签后的云桥 subject 才会", async () => {
    const body = { subject, code: "ABC234", decision: "confirm" };
    const forged = await confirm({}, body, true, "f".repeat(64));
    expect(forged.response.status).toBe(401);
    expect(forged.base.webLogin.confirm).not.toHaveBeenCalled();
    const signed = await confirm({}, body);
    expect(signed.response.status).toBe(200);
    expect(signed.base.webLogin.confirm).toHaveBeenCalledWith(body);
  });

  it("多余字段（例如 userId）被拒绝，不会执行", async () => {
    const { response, base } = await confirm({}, { subject, code: "ABC234", decision: "confirm", userId: 9 });
    expect(response.status).toBe(400);
    expect(base.webLogin.confirm).not.toHaveBeenCalled();
  });

  it("accepts the QR confirmation token only with a valid signed request", async () => {
    const code="A".repeat(28);
    const {response,base}=await confirm({}, {subject,code,decision:"preview"});
    expect(response.status).toBe(200);
    expect(base.webLogin.confirm).toHaveBeenCalledWith({subject,code,decision:"preview"});
    expect((await confirm({}, {subject,code:"Z".repeat(28),decision:"confirm"})).response.status).toBe(400);
  });

  it("无效码对外是 404 invalid_code，限流是 429", async () => {
    const invalid = await confirm({ webLogin: { enabled: true, confirm: async () => ({ outcome: "invalid" }) } }, { subject, code: "ABC234", decision: "confirm" });
    expect(invalid.response.status).toBe(404);
    expect(await invalid.response.json()).toEqual({ error: "invalid_code" });
    const limited = await confirm({ webLogin: { enabled: true, confirm: async () => ({ outcome: "rate_limited" }) } }, { subject, code: "ABC234", decision: "confirm" });
    expect(limited.response.status).toBe(429);
  });

  it("重放的 nonce 被拒绝", async () => {
    const { response } = await confirm({ claimNonce: async () => false }, { subject, code: "ABC234", decision: "confirm" });
    expect(response.status).toBe(401);
  });
});
