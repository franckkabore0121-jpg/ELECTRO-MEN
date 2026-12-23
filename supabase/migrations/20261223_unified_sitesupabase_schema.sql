-- ============================================================================
-- ELECTRO-MEN : Migration SQL unique et idempotente (siteSupabase + Electromen_bf)
-- Date : 2026-12-23
--
-- OBJECTIF :
--   Aligner en UNE SEULE exécution toutes les tables et colonnes écrites par
--   l'espace Admin ELECTRO-MEN (camelCase historiques + snake_case + colonne
--   JSONB `payload` pour les métadonnées variables), les RLS/GRANT, le bucket
--   Storage `electromen-image`, la publication Realtime et le rechargement du
--   cache schéma PostgREST.
--
-- SÉCURITÉ :
--   * STRICTEMENT ADDITIF ET IDEMPOTENT (IF NOT EXISTS / DO $$ / ON CONFLICT DO NOTHING)
--   * AUCUN DROP, AUCUN TRUNCATE, AUCUN DELETE, AUCUNE réinitialisation de données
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
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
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
  ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_by text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

INSERT INTO public.academy_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2) public.app_contents (contenus transverses / bannières / sections images)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_contents (
  id text PRIMARY KEY,
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.app_contents
  ADD COLUMN IF NOT EXISTS content jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_by text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

-- ----------------------------------------------------------------------------
-- 3) public.academy_audit_log
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.academy_audit_log (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  actor text,
  action text,
  target_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 4) public.courses (camelCase historiques + snake_case étendues + JSONB payload)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.courses (
  id text PRIMARY KEY,
  title text NOT NULL,
  category text DEFAULT '',
  domain text NOT NULL DEFAULT 'informatique',
  level text,
  duration text,
  "coursesCount" integer,
  "modulesCount" integer,
  rating numeric,
  price numeric NOT NULL DEFAULT 0,
  "isFree" boolean NOT NULL DEFAULT false,
  badge text,
  description text DEFAULT '',
  instructor text,
  "imageUrl" text,
  "videoUrl" text,
  "accessUrl" text,
  "hasAccessUrl" boolean NOT NULL DEFAULT false,
  "pdfUrl" text,
  "pdfTitle" text,
  syllabus jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'published',
  "isPublished" boolean NOT NULL DEFAULT true,
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  summary text,
  currency text NOT NULL DEFAULT 'FCFA',
  prerequisites jsonb NOT NULL DEFAULT '[]'::jsonb,
  deliverables jsonb NOT NULL DEFAULT '[]'::jsonb,
  cta jsonb,
  display_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  is_deleted boolean NOT NULL DEFAULT false,
  deleted_at timestamptz
);

ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS category text DEFAULT '',
  ADD COLUMN IF NOT EXISTS domain text NOT NULL DEFAULT 'informatique',
  ADD COLUMN IF NOT EXISTS level text,
  ADD COLUMN IF NOT EXISTS duration text,
  ADD COLUMN IF NOT EXISTS "coursesCount" integer,
  ADD COLUMN IF NOT EXISTS "modulesCount" integer,
  ADD COLUMN IF NOT EXISTS rating numeric,
  ADD COLUMN IF NOT EXISTS price numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "isFree" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS badge text,
  ADD COLUMN IF NOT EXISTS description text DEFAULT '',
  ADD COLUMN IF NOT EXISTS instructor text,
  ADD COLUMN IF NOT EXISTS "imageUrl" text,
  ADD COLUMN IF NOT EXISTS "videoUrl" text,
  ADD COLUMN IF NOT EXISTS "accessUrl" text,
  ADD COLUMN IF NOT EXISTS "hasAccessUrl" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "pdfUrl" text,
  ADD COLUMN IF NOT EXISTS "pdfTitle" text,
  ADD COLUMN IF NOT EXISTS syllabus jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'published',
  ADD COLUMN IF NOT EXISTS "isPublished" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS summary text,
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'FCFA',
  ADD COLUMN IF NOT EXISTS prerequisites jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS deliverables jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS cta jsonb,
  ADD COLUMN IF NOT EXISTS display_order integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_by text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_courses_domain_display_order
  ON public.courses (domain, display_order);

-- ----------------------------------------------------------------------------
-- 5) public.course_enrollments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.course_enrollments (
  id text PRIMARY KEY,
  course_id text,
  user_email text,
  user_name text,
  phone text,
  status text NOT NULL DEFAULT 'pending',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 6) public.investment_operations (toutes les colonnes + JSONB payload)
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
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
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
  ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz NOT NULL DEFAULT now();

-- ----------------------------------------------------------------------------
-- 7) public.boutiques (+ JSONB payload + soft-delete)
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

-- ----------------------------------------------------------------------------
-- 8) public.investor_activities (+ JSONB payload)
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

-- ----------------------------------------------------------------------------
-- 9) public.investor_documents (+ JSONB payload)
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

-- ----------------------------------------------------------------------------
-- 10) public.products (ajouts additifs uniquement si la table existe déjà)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.products') IS NOT NULL THEN
    ALTER TABLE public.products
      ADD COLUMN IF NOT EXISTS country_code text,
      ADD COLUMN IF NOT EXISTS country text,
      ADD COLUMN IF NOT EXISTS flag text,
      ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 11) GRANTS & RLS COHÉRENTS (lecture publique, écritures authenticated)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
  policy_name text;
  has_soft_delete boolean;
  select_expr text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'academy_settings',
    'app_contents',
    'products',
    'boutiques',
    'courses',
    'investment_operations',
    'investor_activities',
    'investor_documents'
  ] LOOP
    IF to_regclass(format('public.%I', tbl)) IS NULL THEN
      CONTINUE;
    END IF;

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

  FOREACH tbl IN ARRAY ARRAY['academy_audit_log', 'course_enrollments'] LOOP
    IF to_regclass(format('public.%I', tbl)) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', tbl);

    policy_name := format('electromen_%s_unified_auth_all', tbl);
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = policy_name
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)',
        policy_name, tbl
      );
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 12) STORAGE : bucket réel electromen-image (idempotent)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public)
    VALUES ('electromen-image', 'electromen-image', true)
    ON CONFLICT (id) DO NOTHING;
  END IF;

  IF to_regclass('storage.objects') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'storage' AND tablename = 'objects'
        AND policyname = 'electromen_image_bucket_public_read'
    ) THEN
      CREATE POLICY electromen_image_bucket_public_read
        ON storage.objects FOR SELECT
        TO anon, authenticated
        USING (bucket_id = 'electromen-image');
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'storage' AND tablename = 'objects'
        AND policyname = 'electromen_image_bucket_auth_insert'
    ) THEN
      CREATE POLICY electromen_image_bucket_auth_insert
        ON storage.objects FOR INSERT
        TO authenticated
        WITH CHECK (bucket_id = 'electromen-image');
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'storage' AND tablename = 'objects'
        AND policyname = 'electromen_image_bucket_auth_update'
    ) THEN
      CREATE POLICY electromen_image_bucket_auth_update
        ON storage.objects FOR UPDATE
        TO authenticated
        USING (bucket_id = 'electromen-image')
        WITH CHECK (bucket_id = 'electromen-image');
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'storage' AND tablename = 'objects'
        AND policyname = 'electromen_image_bucket_auth_delete'
    ) THEN
      CREATE POLICY electromen_image_bucket_auth_delete
        ON storage.objects FOR DELETE
        TO authenticated
        USING (bucket_id = 'electromen-image');
    END IF;
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Droits insuffisants sur storage.objects : vérifiez les politiques du bucket electromen-image dans Storage > Policies.';
END $$;

-- ----------------------------------------------------------------------------
-- 13) REALTIME + RECHARGEMENT POSTGREST
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY ARRAY[
      'academy_settings',
      'app_contents',
      'products',
      'boutiques',
      'courses',
      'investment_operations',
      'investor_activities',
      'investor_documents'
    ] LOOP
      IF to_regclass(format('public.%I', tbl)) IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      END IF;
    END LOOP;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- VÉRIFICATION LECTURE SEULE (comparaison avec le code)
-- ============================================================================
-- SELECT table_name, column_name, data_type, is_nullable
-- FROM information_schema.columns
-- WHERE table_schema = 'public'
--   AND table_name IN (
--     'academy_settings',
--     'app_contents',
--     'courses',
--     'investment_operations',
--     'boutiques',
--     'investor_activities',
--     'investor_documents',
--     'products'
--   )
-- ORDER BY table_name, ordinal_position;
