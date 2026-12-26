import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { ENV } from "./env";

import { sdk } from "./sdk";

describe("SDKServer guest sessions", () => {
  beforeEach(() => {
    const previous = ENV.cookieSecret;
    ENV.cookieSecret = randomUUID();
    return () => { ENV.cookieSecret = previous; };
  });
  it("keeps the original editing marker inside the signed login session", async()=>{
    const storySession="1".repeat(64);
    const token=await sdk.createSessionToken("wx:test",{name:"测试",storySession,sessionVersion:1});
    expect(await sdk.verifySession(token)).toMatchObject({storySession,sessionVersion:1});
    const next=await sdk.createSessionToken("wx:test",{name:"测试",sessionVersion:1});
    expect(await sdk.verifySession(next)).not.toHaveProperty("storySession");
  });
  it("round-trips a signed guest session when the local app id is empty", async () => {
    const token = await sdk.createSessionToken("guest:test-browser", {
      name: "Guest",
    });

    await expect(sdk.verifySession(token)).resolves.toEqual({
      // 不带 sessionVersion claim 的旧 token 仍然可验证：用户从没撤销过会话时
      // 接受它们，否则一次上线就把所有人踢下线。
      sessionVersion: null,
      openId: "guest:test-browser",
      appId: "drinking-time",
      name: "Guest",
    });
  });
});
