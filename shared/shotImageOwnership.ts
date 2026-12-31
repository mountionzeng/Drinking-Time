import { normalizeShotIdentity } from "./shotIdentity";

/** An explicit use is not a transfer of an existing live owner. */
export function resolveShotImageOwner(input: {
  shotIdentity?: string | null;
  liveShotIds: ReadonlySet<string>;
  reclassifiedShotId?: string | null;
  referenceShotIds?: Iterable<string>;
  legacyShotId?: string | null;
}): string | null {
  const liveId = (value?: string | null) => {
    const id = normalizeShotIdentity(value);
    return id && input.liveShotIds.has(id) ? id : null;
  };
  const owner = liveId(input.reclassifiedShotId) ?? liveId(input.shotIdentity);
  if (owner) return owner;
  const references = new Set(Array.from(input.referenceShotIds ?? [], liveId).filter(id => id !== null));
  if (references.size === 1) return references.values().next().value ?? null;
  const storedId = normalizeShotIdentity(input.shotIdentity);
  const legacyId = liveId(input.legacyShotId);
  const isGenjiAlias = storedId && /^genji-s0*\d+$/.test(storedId) && legacyId && /^legacy-sh0*\d+(?:-|$)/.test(legacyId) && Number(/\d+/.exec(storedId)?.[0]) === Number(/\d+/.exec(legacyId)?.[0]);
  return references.size === 0 && (!storedId || isGenjiAlias) ? legacyId : null;
}
