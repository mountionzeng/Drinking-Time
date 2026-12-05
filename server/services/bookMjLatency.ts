import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ImageGenResult } from "./imageGen";

export type BookMjGateway = "legnext" | "302";
export type BookMjFollow = {
  userId: number;
  storyId: number;
  chapterId: number;
  moduleId: string;
  requestId: string;
  receipt: string;
  acceptedAt: number;
  followUntil: number;
};
export type BookMjLatencySnapshot = {
  avoidUntil: { legnext: number; "302": number };
  pending: Array<{ id: string; gateway: BookMjGateway; acceptedAt: number }>;
  follows: BookMjFollow[];
};

const slowMs = 120_000;
const cooldownMs = 10 * 60_000;
const defaultPersistPath = join(process.cwd(), ".webdev", "book-mj-state-local.json");

function persistPath() {
  const override = process.env.BOOK_MJ_STATE_PATH?.trim();
  if (override) return override;
  const local = process.env.LOCAL_PERSIST_PATH?.trim();
  if (local) return `${local}.book-mj-state.json`;
  return defaultPersistPath;
}

function persistEnabled() {
  if (process.env.BOOK_MJ_STATE_PATH?.trim()) return true;
  if (process.env.VITEST || process.env.NODE_ENV === "test") return false;
  const local = process.env.LOCAL_PERSIST_PATH?.trim();
  if (local) return true;
  return true;
}

export class BookMjLatency {
  private readonly pending = new Map<
    string,
    { gateway: BookMjGateway; acceptedAt: number }
  >();
  private readonly avoidUntil = { legnext: 0, "302": 0 };
  private readonly follows = new Map<string, BookMjFollow>();
  private ready = false;
  constructor(private readonly storePath = persistPath(), private readonly writable = persistEnabled()) {}

  private hydrate() {
    if (this.ready) return;
    this.ready = true;
    if (!this.writable) return;
    try {
      this.restore(JSON.parse(readFileSync(this.storePath, "utf8")));
    } catch {
      /* Missing or unreadable state starts empty; receipts on tasks remain authoritative. */
    }
  }

  private persist() {
    if (!this.writable) return;
    try {
      mkdirSync(dirname(this.storePath), { recursive: true });
      const temporary = this.storePath + "." + process.pid + ".tmp";
      writeFileSync(temporary, JSON.stringify(this.snapshot()), { mode: 0o600 });
      renameSync(temporary, this.storePath);
    } catch (error) {
      console.warn("[bookMjLatency] persist failed", error instanceof Error ? error.message : error);
    }
  }

  snapshot(now = Date.now()): BookMjLatencySnapshot {
    this.prune(now);
    return {
      avoidUntil: { ...this.avoidUntil },
      pending: [...this.pending].map(([id, job]) => ({ id, ...job })),
      follows: [...this.follows.values()].filter(follow => follow.followUntil > now),
    };
  }

  restore(state: BookMjLatencySnapshot, now = Date.now()) {
    this.pending.clear();
    this.follows.clear();
    this.avoidUntil.legnext = Number(state.avoidUntil?.legnext) || 0;
    this.avoidUntil["302"] = Number(state.avoidUntil?.["302"]) || 0;
    for (const job of state.pending ?? []) {
      if (job?.id && (job.gateway === "legnext" || job.gateway === "302"))
        this.pending.set(job.id, { gateway: job.gateway, acceptedAt: Number(job.acceptedAt) || now });
    }
    for (const follow of state.follows ?? []) {
      if (follow?.receipt && follow.requestId && follow.followUntil > now)
        this.follows.set(follow.receipt, follow);
    }
    this.ready = true;
    this.prune(now);
  }

  private prune(now: number) {
    for (const [id, job] of this.pending) {
      if (now - job.acceptedAt >= slowMs + cooldownMs) this.pending.delete(id);
    }
    for (const [id, follow] of this.follows) {
      if (follow.followUntil <= now) this.follows.delete(id);
    }
  }

  accepted(id: string, gateway: BookMjGateway, now = Date.now()) {
    this.hydrate();
    this.prune(now);
    this.pending.set(id, { gateway, acceptedAt: now });
    this.persist();
  }

  rememberFollow(follow: Omit<BookMjFollow, "followUntil"> & { followUntil?: number }, now = Date.now()) {
    this.hydrate();
    const followUntil = follow.followUntil ?? now + cooldownMs;
    if (followUntil <= now) return;
    this.follows.set(follow.receipt, { ...follow, followUntil });
    this.persist();
  }

  dropFollow(receipt: string) {
    this.hydrate();
    if (this.follows.delete(receipt)) this.persist();
  }

  activeFollows(now = Date.now()) {
    this.hydrate();
    this.prune(now);
    return [...this.follows.values()];
  }

  congested(gateway: BookMjGateway, now = Date.now()) {
    this.hydrate();
    this.avoidUntil[gateway] = now + cooldownMs;
    this.persist();
  }

  observed(id: string, result: ImageGenResult, now = Date.now()) {
    this.hydrate();
    const job = this.pending.get(id);
    if (!job || (result.status !== "ok" && !result.providerConfirmedFailure))
      return;
    this.pending.delete(id);
    this.dropFollow(id);
    if (
      result.errorCode === "upstream_timeout" ||
      (now - job.acceptedAt >= slowMs && now - job.acceptedAt < slowMs + cooldownMs)
    )
      this.congested(job.gateway, now);
    else this.persist();
  }

  preferred(now = Date.now()): BookMjGateway {
    this.hydrate();
    this.prune(now);
    const until = { ...this.avoidUntil };
    for (const { gateway, acceptedAt } of this.pending.values()) {
      if (now - acceptedAt >= slowMs)
        until[gateway] = Math.max(
          until[gateway],
          acceptedAt + slowMs + cooldownMs
        );
    }
    return until.legnext > now && until.legnext > until["302"]
      ? "302"
      : "legnext";
  }
}

export const bookMjLatency = new BookMjLatency();
