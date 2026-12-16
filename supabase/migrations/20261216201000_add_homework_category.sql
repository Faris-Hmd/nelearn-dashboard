ALTER TABLE public.homeworks
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'lecture';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'homeworks_category_check'
      AND conrelid = 'public.homeworks'::regclass
  ) THEN
    ALTER TABLE public.homeworks
      ADD CONSTRAINT homeworks_category_check
      CHECK (category = ANY (ARRAY['lecture'::text, 'lab'::text, 'practice'::text]));
  END IF;
END
$$;
