import { EXCERPT_LENGTH } from './blog.constants';

/**
 * BLG-09: the short text shown with a search result. Whitespace is collapsed and
 * long text is cut so the result, including the final "…", is at most
 * maxLength characters. Characters are counted as code points, so emoji and
 * Arabic text are never split in the middle.
 */
export function makeExcerpt(body: string, maxLength = EXCERPT_LENGTH): string {
  if (maxLength <= 0) return '';
  const text = body.replace(/\s+/g, ' ').trim();
  const chars = Array.from(text);
  if (chars.length <= maxLength) return text;
  const cut = chars
    .slice(0, maxLength - 1)
    .join('')
    .trimEnd();
  return `${cut}…`;
}
