-- ============================================================================
-- ELECTRO-MEN : Correctif SQL idempotent (investment_operations + academy_settings)
-- Date : 2026-12-22
--
-- RÈGLES :
--   * STRICTEMENT ADDITIF ET IDEMPOTENT (IF NOT EXISTS / DO $$ / ON CONFLICT DO NOTHING)
--   * AUCUN DROP, AUCUN TRUNCATE, AUCUN DELETE
--   * À exécuter sur siteSupabase (et academy_settings sur Electromen_bf si besoin)
-- ============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1) public.academy_settings (ligne unique id = 'default')
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.academy_settings (
  id text PRIMARY KEY,
  hero_title text NOT NULL DEFAULT 'ELECTRO-MEN ACADÉMIQUE',
  hero_subtitle text NOT NULL DEFAULT 'Formation pratique : apprendre avec des livrables et des compétences concrètes.',
  hero_image_url text,
  hero_animation text NOT NULL DEFAULT 'gold-shimmer',
  hero_cta jsonb NOT NULL DEFAULT jsonb_build_object(
    'enabled', false,
    'label', 'Découvrir nos formations',
    'actionType', 'whatsapp',
    'targetUrl', '',
    'whatsappNumber', '+22667314605',
    'whatsappMessage', ''
  ),
  formations_video_url text,
  domains jsonb NOT NULL DEFAULT '[]'::jsonb,
  empty_state_title text NOT NULL DEFAULT 'Aucune formation publiée pour le moment',
  empty_state_message text NOT NULL DEFAULT 'Nos prochains programmes pratiques en Informatique, Électronique et Électrotechnique seront publiés ici très bientôt.',
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.academy_settings
  ADD COLUMN IF NOT EXISTS hero_title text NOT NULL DEFAULT 'ELECTRO-MEN ACADÉMIQUE',
  ADD COLUMN IF NOT EXISTS hero_subtitle text NOT NULL DEFAULT 'Formation pratique : apprendre avec des livrables et des compétences concrètes.',
  ADD COLUMN IF NOT EXISTS hero_image_url text,
  ADD COLUMN IF NOT EXISTS hero_animation text NOT NULL DEFAULT 'gold-shimmer',
  ADD COLUMN IF NOT EXISTS hero_cta jsonb NOT NULL DEFAULT jsonb_build_object(
    'enabled', false,
    'label', 'Découvrir nos formations',
    'actionType', 'whatsapp',
    'targetUrl', '',
    'whatsappNumber', '+22667314605',
    'whatsappMessage', ''
  ),
  ADD COLUMN IF NOT EXISTS formations_video_url text,
  ADD COLUMN IF NOT EXISTS domains jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS empty_state_title text NOT NULL DEFAULT 'Aucune formation publiée pour le moment',
  ADD COLUMN IF NOT EXISTS empty_state_message text NOT NULL DEFAULT 'Nos prochains programmes pratiques en Informatique, Électronique et Électrotechnique seront publiés ici très bientôt.',
  ADD COLUMN IF NOT EXISTS updated_by text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

INSERT INTO public.academy_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.academy_settings ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.academy_settings TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.academy_settings TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'academy_settings'
      AND policyname = 'electromen_academy_settings_sync_select'
  ) THEN
    CREATE POLICY electromen_academy_settings_sync_select
      ON public.academy_settings FOR SELECT
      TO anon, authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'academy_settings'
      AND policyname = 'electromen_academy_settings_sync_insert'
  ) THEN
    CREATE POLICY electromen_academy_settings_sync_insert
      ON public.academy_settings FOR INSERT
      TO authenticated
      WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'academy_settings'
      AND policyname = 'electromen_academy_settings_sync_update'
  ) THEN
    CREATE POLICY electromen_academy_settings_sync_update
      ON public.academy_settings FOR UPDATE
      TO authenticated
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2) public.investment_operations (toutes les colonnes envoyées par siteSupabase.ts)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.investment_operations (
  id text PRIMARY KEY,
  ref text,
  title text NOT NULL,
  category text,
  sector text,
  "categoryStyle" text,
  yield text,
  "yieldType" text,
  description text DEFAULT '',
  objective text,
  conditions text,
  duration text,
  risk text,
  "riskColor" text,
  "targetAmount" numeric NOT NULL DEFAULT 0,
  "collectedAmount" numeric NOT NULL DEFAULT 0,
  percent numeric NOT NULL DEFAULT 0,
  distribution text,
  "investorsCount" integer NOT NULL DEFAULT 0,
  privilege text,
  "isPublished" boolean NOT NULL DEFAULT true,
  "cycleNumber" integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'published',
  "offerStatus" text NOT NULL DEFAULT 'Ouvert',
  "sharePrice" numeric NOT NULL DEFAULT 0,
  "availableShares" integer NOT NULL DEFAULT 0,
  "subscribedShares" integer NOT NULL DEFAULT 0,
  "openDate" text,
  "closeDate" text,
  "contractClauseText" text,
  "contractClausePdfUrl" text,
  "contractClausePdfName" text,
  "contractClauseUpdatedAt" text,
  "clauseDigest" text,
  offers jsonb NOT NULL DEFAULT '[]'::jsonb,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.investment_operations
  ADD COLUMN IF NOT EXISTS ref text,
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS sector text,
  ADD COLUMN IF NOT EXISTS "categoryStyle" text,
  ADD COLUMN IF NOT EXISTS yield text,
  ADD COLUMN IF NOT EXISTS "yieldType" text,
  ADD COLUMN IF NOT EXISTS description text DEFAULT '',
  ADD COLUMN IF NOT EXISTS objective text,
  ADD COLUMN IF NOT EXISTS conditions text,
  ADD COLUMN IF NOT EXISTS duration text,
  ADD COLUMN IF NOT EXISTS risk text,
  ADD COLUMN IF NOT EXISTS "riskColor" text,
  ADD COLUMN IF NOT EXISTS "targetAmount" numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "collectedAmount" numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS percent numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS distribution text,
  ADD COLUMN IF NOT EXISTS "investorsCount" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS privilege text,
  ADD COLUMN IF NOT EXISTS "isPublished" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "cycleNumber" integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'published',
  ADD COLUMN IF NOT EXISTS "offerStatus" text NOT NULL DEFAULT 'Ouvert',
  ADD COLUMN IF NOT EXISTS "sharePrice" numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "availableShares" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "subscribedShares" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "openDate" text,
  ADD COLUMN IF NOT EXISTS "closeDate" text,
  ADD COLUMN IF NOT EXISTS "contractClauseText" text,
  ADD COLUMN IF NOT EXISTS "contractClausePdfUrl" text,
  ADD COLUMN IF NOT EXISTS "contractClausePdfName" text,
  ADD COLUMN IF NOT EXISTS "contractClauseUpdatedAt" text,
  ADD COLUMN IF NOT EXISTS "clauseDigest" text,
  ADD COLUMN IF NOT EXISTS offers jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.investment_operations ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.investment_operations TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.investment_operations TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'investment_operations'
      AND policyname = 'electromen_investment_operations_sync_select'
  ) THEN
    CREATE POLICY electromen_investment_operations_sync_select
      ON public.investment_operations FOR SELECT
      TO anon, authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'investment_operations'
      AND policyname = 'electromen_investment_operations_sync_insert'
  ) THEN
    CREATE POLICY electromen_investment_operations_sync_insert
      ON public.investment_operations FOR INSERT
      TO authenticated
      WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'investment_operations'
      AND policyname = 'electromen_investment_operations_sync_update'
  ) THEN
    CREATE POLICY electromen_investment_operations_sync_update
      ON public.investment_operations FOR UPDATE
      TO authenticated
      USING (true)
      WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'investment_operations'
      AND policyname = 'electromen_investment_operations_sync_delete'
  ) THEN
    CREATE POLICY electromen_investment_operations_sync_delete
      ON public.investment_operations FOR DELETE
      TO authenticated
      USING (true);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3) Rechargement immédiat du cache PostgREST
-- ----------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
