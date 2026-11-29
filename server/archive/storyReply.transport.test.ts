import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import superjson from "superjson";
import { createTRPCClient, httpBatchStreamLink, httpLink } from "@trpc/client";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { expect, it, vi } from "vitest";
import type { TrpcContext } from "../_core/context";
import { router } from "../_core/trpc";
import { storyAgentRouter } from "../routers/storyAgent";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("../_core/agentChannel", () => ({ hasStoryAgentCompute: () => true, invokeAgent: invoke }));

it("delivers the first chat reply while extraction is pending and keeps non-streaming clients compatible", async () => {
  const routes = router({storyAgent: storyAgentRouter});
  const app = express();
  app.use("/trpc", createExpressMiddleware({
    router: routes, createContext: ({req, res}) => ({ req, res, user: {id: 42, role: "user"} as TrpcContext["user"] }),
  }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const options = {url: "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/trpc", transformer: superjson};
  const card = { text: JSON.stringify({card: { content: "海边的傍晚", rawText: "今天有点烦" }, read: null}), modelLabel: "mock" };
  const answer = {text: "先聊聊那天的光线。", modelLabel: "mock"};
  const extraction = Promise.withResolvers<typeof card>();
  try {
    invoke.mockResolvedValueOnce(answer).mockReturnValueOnce(extraction.promise);
    const stream = createTRPCClient<typeof routes>({links: [httpBatchStreamLink(options)]});
    const first = await stream.storyAgent.chat.mutate({message: "今天有点烦", streamExtraction: true});
    expect(first.reply).toBe(answer.text);
    expect(first).toMatchObject({card: null});
    if (!("whenExtracted" in first) || !first.whenExtracted) throw new Error("missing extraction stream");
    extraction.resolve(card);
    expect((await first.whenExtracted).card?.content).toBe("海边的傍晚");
    invoke.mockResolvedValueOnce(answer).mockResolvedValueOnce(card);
    const legacy = createTRPCClient<typeof routes>({links: [httpLink(options)]});
    const complete = await legacy.storyAgent.chat.mutate({message: "今天有点烦"});
    expect(complete).toMatchObject({card: {content: "海边的傍晚"}});
    expect(complete).not.toHaveProperty("whenExtracted");
  } finally {
    extraction.resolve(card);
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
