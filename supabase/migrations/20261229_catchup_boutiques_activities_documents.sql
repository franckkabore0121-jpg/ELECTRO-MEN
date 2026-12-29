-- ============================================================================
-- ELECTRO-MEN : Script SQL complet de rattrapage (siteSupabase)
-- Date : 2026-12-29
--
-- OBJECTIF :
--   Corriger définitivement les erreurs PostgREST PGRST205 ("Could not find
--   the table 'public.<table>' in the schema cache") pour :
--     1) public.boutiques
--     2) public.investor_activities
--     3) public.investor_documents
--
--   À exécuter dans le SQL Editor du projet Supabase officiel (siteSupabase).
--
-- SÉCURITÉ :
--   * STRICTEMENT ADDITIF ET IDEMPOTENT (IF NOT EXISTS / DO $$)
--   * AUCUN DROP, AUCUN TRUNCATE, AUCUN DELETE, AUCUNE perte de données
--   * RLS activée sur chaque table (lecture publique filtrée sur soft-delete
--     pour boutiques ; écritures réservées au rôle authenticated / service_role)
--   * Aucune donnée fictive insérée
-- ============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1) public.boutiques
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 2) public.investor_activities
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.investor_activities (
  id text PRIMARY KEY,
  title text NOT NULL,
  description text DEFAULT '',
  sector text,
  badge text,
  "imageUrl" text,
  date text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.investor_activities
  ADD COLUMN IF NOT EXISTS description text DEFAULT '',
  ADD COLUMN IF NOT EXISTS sector text,
  ADD COLUMN IF NOT EXISTS badge text,
  ADD COLUMN IF NOT EXISTS "imageUrl" text,
  ADD COLUMN IF NOT EXISTS date text,
  ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_investor_activities_updated_at
  ON public.investor_activities ("updatedAt" DESC);

-- ----------------------------------------------------------------------------
-- 3) public.investor_documents
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.investor_documents (
  id text PRIMARY KEY,
  title text NOT NULL,
  description text,
  format text DEFAULT 'PDF',
  size text,
  url text,
  date text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.investor_documents
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS format text DEFAULT 'PDF',
  ADD COLUMN IF NOT EXISTS size text,
  ADD COLUMN IF NOT EXISTS url text,
  ADD COLUMN IF NOT EXISTS date text,
  ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_investor_documents_updated_at
  ON public.investor_documents ("updatedAt" DESC);

-- ----------------------------------------------------------------------------
-- 4) GRANTS, RLS & POLITIQUES (idempotent)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
  policy_name text;
  has_soft_delete boolean;
  select_expr text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'boutiques',
    'investor_activities',
    'investor_documents'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO anon, authenticated', tbl);
    EXECUTE format('GRANT INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', tbl);

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'is_deleted'
    ) INTO has_soft_delete;

    select_expr := CASE
      WHEN has_soft_delete THEN 'COALESCE(is_deleted, false) = false'
      ELSE 'true'
    END;

    policy_name := format('electromen_%s_unified_select', tbl);
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = policy_name
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO anon, authenticated USING (%s)',
        policy_name, tbl, select_expr
      );
    END IF;

    policy_name := format('electromen_%s_unified_insert', tbl);
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = policy_name
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (true)',
        policy_name, tbl
      );
    END IF;

    policy_name := format('electromen_%s_unified_update', tbl);
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = policy_name
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (true) WITH CHECK (true)',
        policy_name, tbl
      );
    END IF;

    policy_name := format('electromen_%s_unified_delete', tbl);
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = policy_name
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (true)',
        policy_name, tbl
      );
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 5) PUBLICATION REALTIME (optionnelle / idempotente)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY ARRAY[
      'boutiques',
      'investor_activities',
      'investor_documents'
    ] LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      END IF;
    END LOOP;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 6) RECHARGEMENT IMMÉDIAT DU CACHE DE SCHÉMA POSTGREST
-- ----------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- VÉRIFICATION LECTURE SEULE (optionnelle)
-- ============================================================================
-- SELECT table_name, column_name, data_type, is_nullable
-- FROM information_schema.columns
-- WHERE table_schema = 'public'
--   AND table_name IN ('boutiques', 'investor_activities', 'investor_documents')
-- ORDER BY table_name, ordinal_position;
