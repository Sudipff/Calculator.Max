export const MAX_TITLE_WORDS = 50;
export const MAX_BODY_WORDS = 200;

/**
 * Counts whitespace-separated words in a string.
 */
export function countWords(text: string | null | undefined): number {
  if (!text) return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * Strictly clamps text to at most `maxWords` words while preserving
 * existing whitespace and line breaks within the allowed portion.
 */
export function clampToMaxWords(
  text: string,
  maxWords: number
): { value: string; wordCount: number; truncated: boolean } {
  if (!text) {
    return { value: '', wordCount: 0, truncated: false };
  }

  const wordRegex = /\S+/g;
  let count = 0;
  let cutIndex = text.length;
  let match: RegExpExecArray | null;

  while ((match = wordRegex.exec(text)) !== null) {
    count += 1;
    if (count === maxWords) {
      cutIndex = match.index + match[0].length;
    } else if (count > maxWords) {
      return {
        value: text.slice(0, cutIndex),
        wordCount: maxWords,
        truncated: true,
      };
    }
  }

  return {
    value: text,
    wordCount: count,
    truncated: false,
  };
}
