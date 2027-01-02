import { constants } from "node:fs";
import { chmod, copyFile, link } from "node:fs/promises";

const FALLBACK_LINK_ERROR_CODES = new Set([
  "EXDEV",
  "EPERM",
  "ENOTSUP",
  "ENOSYS",
  "EMLINK",
]);

/**
 * Link an immutable media file into a new destination path without duplicating
 * bytes on disk. Only falls back to an exclusive copy when the filesystem or
 * OS refuses hard linking (for example across mount points).
 *
 * Callers must ONLY use this for write-once media files (`take-*`, `export-*`,
 * `mailbox-*`, managed 32-hex audio keys, or unique collaboration image names)
 * that are never mutated in place. Deleting or replacing an entry only unlinks
 * that path or points the DB at a brand-new filename, so peers stay isolated.
 */
export async function linkOrCopyImmutableFile(
  sourcePath: string,
  targetPath: string,
  options?: {
    fallbackMode?: number;
    linkFn?: (src: string, dest: string) => Promise<void>;
    copyFn?: (src: string, dest: string, flags: number) => Promise<void>;
  }
): Promise<"linked" | "copied"> {
  const linkFn = options?.linkFn ?? link;
  const copyFn = options?.copyFn ?? copyFile;
  try {
    await linkFn(sourcePath, targetPath);
    return "linked";
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (!code || !FALLBACK_LINK_ERROR_CODES.has(code)) {
      throw error;
    }
    await copyFn(sourcePath, targetPath, constants.COPYFILE_EXCL);
    if (options?.fallbackMode !== undefined) {
      await chmod(targetPath, options.fallbackMode);
    }
    return "copied";
  }
}
