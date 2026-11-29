import { ACTIVITY_VISIT_HEADER } from "@shared/activityJourney";
import { configureActivitySignals, getActivityVisitId } from "@/features/activityJourney/activityJourney";
import { assertCurrentApp } from '@/features/appVersion/releaseCheck';
import { trpc } from "@/lib/trpc";
import { refreshComputeAfterMutation } from "@/features/computeAccount/computeBalanceRefresh";
import {
  MutationCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { httpBatchLink, httpBatchStreamLink, httpLink, splitLink } from "@trpc/client";
import { createRoot } from "react-dom/client";
import superjson from "superjson";
import App from "./App";
import "./index.css";

const queryClient: QueryClient = new QueryClient({
  mutationCache: new MutationCache({
    onSettled: () => refreshComputeAfterMutation(queryClient),
  }),
});

queryClient.getQueryCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.query.state.error;
    console.error("[API Query Error]", error);
  }
});

queryClient.getMutationCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.mutation.state.error;
    console.error("[API Mutation Error]", error);
  }
});

const httpLinkOptions = {
  url: "/api/trpc",
  transformer: superjson,
  fetch(input: URL | RequestInfo, init?: RequestInit) {
    if (init?.method?.toUpperCase() === 'POST') assertCurrentApp();
    const headers = new Headers(init?.headers);
    if (init?.method?.toUpperCase() === "POST") {
      const visitId = getActivityVisitId();
      if (visitId) headers.set(ACTIVITY_VISIT_HEADER, visitId);
    }
    return globalThis.fetch(input, {
      ...(init ?? {}),
      credentials: "include",
      headers,
    });
  },
};

// These reads open the manuscript or its picture history. Keep them in a
// separate batch so a background job check cannot hold the editor closed.
const bookWorkspaceReads = new Set([
  "storyAgent.storyList", "storyAgent.storyGet", "bookWorkflow.get",
  "chapters.bookEntry", "chapters.list", "chapters.get", "chapters.shotPictures",
  "bookMedia.pictureHistory",
]);

const trpcClient = trpc.createClient({
  links: [
    splitLink({
      condition: op => op.type === "mutation",
      // 变更请求单发，不合批。服务端 101 个 mutation 覆盖了全部 LLM 调用
      // （chat / riff / transcribe / generate* / analyze* …），单次几十秒是常态。
      // 合批的话整批要等最慢的那个一起返回，一个慢生成会把同批里的轻量操作全拖住，
      // 界面表现就是"点哪都在转圈"。
      true: splitLink({
        condition: op => op.path === "storyAgent.chat" && !!(op.input as { streamExtraction?: boolean })?.streamExtraction,
        true: httpBatchStreamLink({ ...httpLinkOptions, maxItems: 1 }),
        false: httpLink(httpLinkOptions),
      }),
      false: splitLink({
        condition: op => bookWorkspaceReads.has(op.path),
        true: httpBatchLink(httpLinkOptions),
        false: httpBatchLink(httpLinkOptions),
      }),
    }),
  ],
});

configureActivitySignals(signal => trpcClient.adminUsers.journeySignal.mutate(signal));

createRoot(document.getElementById("root")!).render(
  <trpc.Provider client={trpcClient} queryClient={queryClient}>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </trpc.Provider>
);
