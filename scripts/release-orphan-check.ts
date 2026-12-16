/**
 * Read-only release gate: list commits that exist on other branches but are not in the release ref.
 * Complements release-inventory-audit (which compares file contents of registered worktrees).
 * Usage: node --import tsx scripts/release-orphan-check.ts [releaseRef=HEAD] [decisions.json]
 * decisions.json: [{ "branch": "dec01-collab", "tip": "<full sha>", "reason": "..." }]
 * A decision is bound to the branch tip, so any new commit on that branch needs a fresh review.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

export type OrphanDecision = { branch: string; tip: string; reason: string };
export type OrphanBranch = { branch: string; tip: string; commits: { sha: string; subject: string }[]; decided: boolean };
export type OrphanReport = { ok: boolean; release: string; branches: OrphanBranch[]; errors: string[] };

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

export function checkOrphans(repo: string, releaseRef = "HEAD", decisions: OrphanDecision[] = []): OrphanReport {
  repo = realpathSync(repo);
  const release = git(repo, "rev-parse", "--verify", `${releaseRef}^{commit}`).trim();
  const refs = git(repo, "for-each-ref", "--format=%(refname)%09%(refname:short)%09%(objectname)", "refs/heads", "refs/remotes")
    .split("\n").filter(Boolean).map(line => line.split("\t") as [string, string, string])
    .filter(([full, , sha]) => sha !== release && !full.endsWith("/HEAD"));
  const branches: OrphanBranch[] = [];
  for (const [, branch, tip] of refs) {
    // `git cherry` marks commits whose patch already exists upstream with "-", so cherry-picked or rebased work is not reported.
    const commits = git(repo, "cherry", release, tip).split("\n").filter(line => line.startsWith("+ "))
      .map(line => line.slice(2).trim()).map(sha => ({ sha, subject: git(repo, "log", "-1", "--format=%s", sha).trim() }));
    if (!commits.length) continue;
    const decided = decisions.some(d => d.branch === branch && d.tip === tip && d.reason?.trim());
    branches.push({ branch, tip, commits, decided });
  }
  const errors: string[] = [];
  for (const d of decisions) {
    const live = branches.find(b => b.branch === d.branch);
    if (!d.reason?.trim()) errors.push(`Decision without reason: ${d.branch}`);
    else if (live && live.tip !== d.tip) errors.push(`Stale decision (branch moved): ${d.branch}`);
  }
  for (const b of branches) if (!b.decided) errors.push(`Unshipped commits on ${b.branch}: ${b.commits.length}`);
  return { ok: errors.length === 0, release, branches, errors };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [ref, file] = process.argv.slice(2);
  const decisions: OrphanDecision[] = file && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  const report = checkOrphans(process.cwd(), ref || "HEAD", decisions);
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.ok ? 0 : 1);
}
