/**
 * BLG-08: tags are trimmed, lower-cased and de-duplicated (first one wins), so
 * "Cairo" and " cairo " are the same tag. Empty tags are dropped. The count and
 * length limits are checked by the DTO validators after this runs.
 */
export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().toLowerCase();
    if (tag === '' || seen.has(tag)) continue;
    seen.add(tag);
    result.push(tag);
  }
  return result;
}

/**
 * For a class-transformer @Transform: normalises an array of strings and leaves
 * anything else untouched, so the validators can reject it with a clear message.
 */
export function normalizeTagsInput(value: unknown): unknown {
  if (Array.isArray(value) && value.every((tag) => typeof tag === 'string')) {
    return normalizeTags(value);
  }
  return value;
}
