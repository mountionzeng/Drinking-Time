import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { linkOrCopyImmutableFile } from "./immutableMediaLink";

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

async function makeTempDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "immutable-link-test-"));
  dirs.push(dir);
  return dir;
}

describe("linkOrCopyImmutableFile", () => {
  it("hardlinks same-filesystem files and isolates delete & replacement across peers", async () => {
    const dir = await makeTempDir();
    const authorPath = path.join(dir, "take-101.mp4");
    const friendAPath = path.join(dir, "take-201.mp4");
    const friendBPath = path.join(dir, "take-301.mp4");
    const friendAReplacement = path.join(dir, "take-202.mp4");
    const payload = Buffer.from("immutable-video-bytes-mancheng");
    const expectedHash = sha256(payload);

    await writeFile(authorPath, payload);
    expect(await linkOrCopyImmutableFile(authorPath, friendAPath)).toBe("linked");
    expect(await linkOrCopyImmutableFile(authorPath, friendBPath)).toBe("linked");

    const [authorStat, aStat, bStat] = await Promise.all([
      stat(authorPath),
      stat(friendAPath),
      stat(friendBPath),
    ]);
    expect(aStat.ino).toBe(authorStat.ino);
    expect(bStat.ino).toBe(authorStat.ino);
    expect(authorStat.nlink).toBe(3);

    // Friend A replaces their asset with a new file and deletes their old link.
    await writeFile(friendAReplacement, Buffer.from("friend-a-new-cut"));
    await unlink(friendAPath);

    expect((await stat(authorPath)).nlink).toBe(2);
    expect(sha256(await readFile(authorPath))).toBe(expectedHash);
    expect(sha256(await readFile(friendBPath))).toBe(expectedHash);
    expect((await readFile(friendAReplacement)).toString()).toBe("friend-a-new-cut");
  });

  it("refuses to overwrite an existing destination file", async () => {
    const dir = await makeTempDir();
    const src = path.join(dir, "src.mp4");
    const dest = path.join(dir, "dest.mp4");
    await writeFile(src, "source");
    await writeFile(dest, "existing");

    await expect(linkOrCopyImmutableFile(src, dest)).rejects.toMatchObject({
      code: "EEXIST",
    });
    expect((await readFile(dest)).toString()).toBe("existing");
  });

  it("falls back to exclusive copy with fallbackMode on EXDEV", async () => {
    const dir = await makeTempDir();
    const src = path.join(dir, "src.bin");
    const dest = path.join(dir, "dest.bin");
    await writeFile(src, "cross-device-payload", { mode: 0o644 });

    const mode = await linkOrCopyImmutableFile(src, dest, {
      fallbackMode: 0o600,
      linkFn: async () => {
        const err = new Error("EXDEV") as NodeJS.ErrnoException;
        err.code = "EXDEV";
        throw err;
      },
    });
    expect(mode).toBe("copied");
    expect((await readFile(dest)).toString()).toBe("cross-device-payload");
    expect((await stat(dest)).mode & 0o777).toBe(0o600);
    // Source permissions must remain untouched.
    expect((await stat(src)).mode & 0o777).toBe(0o644);
  });
});
