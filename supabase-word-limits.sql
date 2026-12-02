-- ====================================================================
-- SUPABASE SQL SCRIPT: Strict Word-Limit Constraints for Notes & Tasks
-- Limits:
--   * Title: max 50 words per note / task
--   * Description / Content body: max 200 words per note / task
-- Run in: Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ====================================================================

-- 1. Immutable word-counting helper (matches client-side /\s+/ split)
CREATE OR REPLACE FUNCTION public.count_words(input_text TEXT)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN input_text IS NULL OR btrim(input_text) = '' THEN 0
    ELSE cardinality(regexp_split_to_array(btrim(input_text), '\s+'))
  END;
$$;

-- 2. Enforce strict word limits on public.notes (NOT VALID preserves legacy rows while enforcing all new inserts/updates)
ALTER TABLE public.notes
  DROP CONSTRAINT IF EXISTS notes_title_max_50_words,
  DROP CONSTRAINT IF EXISTS notes_content_max_200_words;

ALTER TABLE public.notes
  ADD CONSTRAINT notes_title_max_50_words
    CHECK (public.count_words(title) <= 50) NOT VALID,
  ADD CONSTRAINT notes_content_max_200_words
    CHECK (public.count_words(content) <= 200) NOT VALID;

-- 3. Enforce strict word limits on public.tasks
ALTER TABLE public.tasks
  DROP CONSTRAINT IF EXISTS tasks_title_max_50_words,
  DROP CONSTRAINT IF EXISTS tasks_description_max_200_words;

ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_title_max_50_words
    CHECK (public.count_words(title) <= 50) NOT VALID,
  ADD CONSTRAINT tasks_description_max_200_words
    CHECK (public.count_words(description) <= 200) NOT VALID;
