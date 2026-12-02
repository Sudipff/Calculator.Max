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
  if (!text || maxWords <= 0) {
    return { value: '', wordCount: 0, truncated: Boolean(text && text.trim().length > 0) };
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

/**
 * Determines whether a keydown or beforeinput event should be blocked immediately
 * before the browser mutates the input/textarea DOM, preventing further word input
 * once `maxWords` has been reached without causing cursor or scroll jumps.
 */
export function shouldBlockWordLimitInput(
  currentValue: string,
  selectionStart: number | null,
  selectionEnd: number | null,
  insertedText: string,
  maxWords: number
): boolean {
  if (!insertedText) return false;

  const start = selectionStart ?? currentValue.length;
  const end = selectionEnd ?? start;
  const prefix = currentValue.slice(0, start);
  const suffix = currentValue.slice(end);
  const candidate = prefix + insertedText + suffix;

  const prevWords = countWords(currentValue);
  const candidateWords = countWords(candidate);

  if (maxWords <= 0) {
    return insertedText.trim().length > 0 || insertedText.length > 0;
  }

  // If inserting whitespace while already at or over the limit (and not deleting words via selection),
  // block immediately so the user cannot start a new word or add trailing spaces/newlines past the cap.
  if (/^\s+$/.test(insertedText) && prevWords >= maxWords && countWords(prefix + suffix) >= maxWords) {
    return true;
  }

  if (candidateWords > maxWords) {
    // Already at or over the limit -> prevent any further word creation immediately
    if (prevWords >= maxWords) {
      return true;
    }
    // Single-character or whitespace input crossing the limit -> block immediately
    if (insertedText.length <= 1) {
      return true;
    }
  }

  return false;
}

export interface WordLimitEditResult {
  value: string;
  wordCount: number;
  blocked: boolean;
  /** Exact caret index to restore when an edit is rejected or partially spliced; null when native caret is fine */
  cursorPos: number | null;
}

/**
 * Authoritative onChange guard that enforces `maxWords` while keeping the user's
 * exact editing point intact. Rejects extra words in-place (instead of chopping
 * off the end of long text) and cleanly splices partial pastes at the cursor.
 */
export function enforceWordLimitEdit(
  prevValue: string,
  nextValue: string,
  maxWords: number,
  nextSelectionEnd?: number | null
): WordLimitEditResult {
  if (nextValue === prevValue) {
    return {
      value: prevValue,
      wordCount: countWords(prevValue),
      blocked: false,
      cursorPos: null,
    };
  }

  const prevWords = countWords(prevValue);
  const nextWords = countWords(nextValue);

  if (maxWords <= 0) {
    if (nextValue.length < prevValue.length) {
      return { value: nextValue, wordCount: nextWords, blocked: false, cursorPos: null };
    }
    const anchor = Math.max(0, Math.min(prevValue.length, (nextSelectionEnd ?? prevValue.length) - (nextValue.length - prevValue.length)));
    return { value: prevValue, wordCount: prevWords, blocked: true, cursorPos: anchor };
  }

  // Always allow deletions / shortening that do not increase word count
  if (nextValue.length < prevValue.length && nextWords <= prevWords) {
    return {
      value: nextValue,
      wordCount: nextWords,
      blocked: false,
      cursorPos: null,
    };
  }

  // Locate exact diff range [prefix, inserted, suffix] anchored to nextSelectionEnd
  const caretHint =
    typeof nextSelectionEnd === 'number' && nextSelectionEnd >= 0
      ? Math.min(nextSelectionEnd, nextValue.length)
      : nextValue.length;

  let prefixLen = 0;
  const maxPrefix = Math.min(prevValue.length, caretHint);
  while (prefixLen < maxPrefix && prevValue[prefixLen] === nextValue[prefixLen]) {
    prefixLen += 1;
  }

  let suffixLen = 0;
  const maxSuffix = Math.min(
    prevValue.length - prefixLen,
    nextValue.length - prefixLen,
    nextValue.length - caretHint
  );
  while (
    suffixLen < maxSuffix &&
    prevValue[prevValue.length - 1 - suffixLen] === nextValue[nextValue.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  const prefix = nextValue.slice(0, prefixLen);
  const inserted = nextValue.slice(prefixLen, nextValue.length - suffixLen);
  const suffix = nextValue.slice(nextValue.length - suffixLen);

  // Within word count, but block adding extra whitespace once already at the word limit
  if (nextWords <= maxWords) {
    if (
      prevWords >= maxWords &&
      inserted.length > 0 &&
      /^\s+$/.test(inserted) &&
      countWords(prefix + suffix) >= maxWords
    ) {
      return {
        value: prevValue,
        wordCount: prevWords,
        blocked: true,
        cursorPos: prefixLen,
      };
    }

    return {
      value: nextValue,
      wordCount: nextWords,
      blocked: false,
      cursorPos: null,
    };
  }

  // Exceeded `maxWords`: if no room remains at the edit point, reject completely without touching the rest of the text
  const baseWordsWithoutInsert = countWords(prefix + suffix);
  if (prevWords >= maxWords && baseWordsWithoutInsert >= maxWords) {
    return {
      value: prevValue,
      wordCount: prevWords,
      blocked: true,
      cursorPos: prefixLen,
    };
  }

  // Partial paste or multi-word insertion when under the limit: splice only as many words as fit at the cursor
  let bestInsert = '';
  const tokenRegex = /\s*\S+/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(inserted)) !== null) {
    const candidateInsert = inserted.slice(0, match.index + match[0].length);
    if (countWords(prefix + candidateInsert + suffix) <= maxWords) {
      bestInsert = candidateInsert;
    } else {
      break;
    }
  }

  if (!bestInsert) {
    return {
      value: prevValue,
      wordCount: prevWords,
      blocked: true,
      cursorPos: prefixLen,
    };
  }

  const splicedValue = prefix + bestInsert + suffix;
  return {
    value: splicedValue,
    wordCount: countWords(splicedValue),
    blocked: true,
    cursorPos: prefixLen + bestInsert.length,
  };
}
