-- ============================================================================
-- ELECTRO-MEN : Migration SQL idempotente pour public.boutiques (siteSupabase)
-- Date : 2026-12-26
--
-- OBJECTIF :
--   Corriger l'erreur PostgREST PGRST205 ("Could not find the table
--   'public.boutiques' in the schema cache") en créant la table public.boutiques
--   de manière strictement additive et idempotente, avec index, droits GRANT,
--   politiques RLS, publication Realtime et rechargement du cache PostgREST.
--
-- SÉCURITÉ :
--   * STRICTEMENT ADDITIF ET IDEMPOTENT (IF NOT EXISTS / DO $$)
--   * AUCUN DROP, AUCUN TRUNCATE, AUCUN DELETE, AUCUNE perte de données
-- ============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated;

CREATE TABLE IF NOT EXISTS public.boutiques (
  id text PRIMARY KEY,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'electronique',
  "categoryLabel" text,
  location text NOT NULL DEFAULT '',
  country text DEFAULT '',
  "countryCode" text DEFAULT '',
  flag text DEFAULT '',
  activities text DEFAULT '',
  "tabId" text,
  status text NOT NULL DEFAULT 'Actif',
  "logoUrl" text,
  phone text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  is_deleted boolean NOT NULL DEFAULT false,
  deleted_at timestamptz
);

ALTER TABLE public.boutiques
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'electronique',
  ADD COLUMN IF NOT EXISTS "categoryLabel" text,
  ADD COLUMN IF NOT EXISTS location text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS country text DEFAULT '',
  ADD COLUMN IF NOT EXISTS "countryCode" text DEFAULT '',
  ADD COLUMN IF NOT EXISTS flag text DEFAULT '',
  ADD COLUMN IF NOT EXISTS activities text DEFAULT '',
  ADD COLUMN IF NOT EXISTS "tabId" text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'Actif',
  ADD COLUMN IF NOT EXISTS "logoUrl" text,
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_boutiques_status
  ON public.boutiques (status);

CREATE INDEX IF NOT EXISTS idx_boutiques_category
  ON public.boutiques (category);

CREATE INDEX IF NOT EXISTS idx_boutiques_updated_at
  ON public.boutiques ("updatedAt" DESC);

CREATE INDEX IF NOT EXISTS idx_boutiques_not_deleted
  ON public.boutiques (id)
  WHERE COALESCE(is_deleted, false) = false;

ALTER TABLE public.boutiques ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.boutiques TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.boutiques TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'boutiques'
      AND policyname = 'electromen_boutiques_unified_select'
  ) THEN
    CREATE POLICY electromen_boutiques_unified_select
      ON public.boutiques FOR SELECT
      TO anon, authenticated
      USING (COALESCE(is_deleted, false) = false);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'boutiques'
      AND policyname = 'electromen_boutiques_unified_insert'
  ) THEN
    CREATE POLICY electromen_boutiques_unified_insert
      ON public.boutiques FOR INSERT
      TO authenticated
      WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'boutiques'
      AND policyname = 'electromen_boutiques_unified_update'
  ) THEN
    CREATE POLICY electromen_boutiques_unified_update
      ON public.boutiques FOR UPDATE
      TO authenticated
      USING (true)
      WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'boutiques'
      AND policyname = 'electromen_boutiques_unified_delete'
  ) THEN
    CREATE POLICY electromen_boutiques_unified_delete
      ON public.boutiques FOR DELETE
      TO authenticated
      USING (true);
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'boutiques'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.boutiques;
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- VÉRIFICATION LECTURE SEULE (optionnelle)
-- ============================================================================
-- SELECT column_name, data_type, is_nullable
-- FROM information_schema.columns
-- WHERE table_schema = 'public' AND table_name = 'boutiques'
-- ORDER BY ordinal_position;
