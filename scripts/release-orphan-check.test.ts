import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { checkOrphans } from "./release-orphan-check";

const roots: string[] = [];
function fixture() {
  const repo = mkdtempSync(path.join(os.tmpdir(), "orphan-check-")); roots.push(repo);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: "pipe" }).trim();
  git("init", "-b", "main"); git("config", "user.name", "T"); git("config", "user.email", "t@example.invalid");
  const commit = (file: string, text: string, msg: string) => { writeFileSync(path.join(repo, file), text); git("add", file); git("commit", "-m", msg); };
  commit("a.txt", "a", "base");
  return { repo, git, commit };
}
afterEach(() => { roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })); });

describe("release orphan check", () => {
  it("passes when every branch is contained in the release ref", () => {
    const { repo, git } = fixture();
    git("branch", "done");
    expect(checkOrphans(repo, "main")).toMatchObject({ ok: true, branches: [] });
  });

  it("reports commits that exist only on another branch", () => {
    const { repo, git, commit } = fixture();
    git("checkout", "-b", "feature-x"); commit("x.txt", "x", "feat: x"); git("checkout", "main");
    const report = checkOrphans(repo, "main");
    expect(report.ok).toBe(false);
    expect(report.branches).toMatchObject([{ branch: "feature-x", commits: [{ subject: "feat: x" }] }]);
  });

  it("ignores work that was cherry-picked into the release ref", () => {
    const { repo, git, commit } = fixture();
    git("checkout", "-b", "feature-x"); commit("x.txt", "x", "feat: x"); const sha = git("rev-parse", "HEAD");
    git("checkout", "main"); commit("other.txt", "o", "diverge"); git("cherry-pick", sha);
    expect(checkOrphans(repo, "main").ok).toBe(true);
  });

  it("accepts a reasoned decision and invalidates it when the branch moves", () => {
    const { repo, git, commit } = fixture();
    git("checkout", "-b", "feature-x"); commit("x.txt", "x", "feat: x"); git("checkout", "main");
    const tip = git("rev-parse", "feature-x");
    expect(checkOrphans(repo, "main", [{ branch: "feature-x", tip, reason: "superseded" }]).ok).toBe(true);
    expect(checkOrphans(repo, "main", [{ branch: "feature-x", tip, reason: " " }]).ok).toBe(false);
    git("checkout", "feature-x"); commit("y.txt", "y", "feat: y"); git("checkout", "main");
    const moved = checkOrphans(repo, "main", [{ branch: "feature-x", tip, reason: "superseded" }]);
    expect(moved.ok).toBe(false);
    expect(moved.errors.join("\n")).toContain("Stale decision");
  });

  it("exits 1 from the CLI when orphans exist", () => {
    const { repo, git, commit } = fixture();
    git("checkout", "-b", "feature-x"); commit("x.txt", "x", "feat: x"); git("checkout", "main");
    const entry = fileURLToPath(new URL("./release-orphan-check.ts", import.meta.url));
    const result = spawnSync(process.execPath, ["--import", createRequire(import.meta.url).resolve("tsx"), entry, "main"], { cwd: repo, encoding: "utf8" });
    expect(result.status, result.stderr).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({ ok: false });
  });
});
