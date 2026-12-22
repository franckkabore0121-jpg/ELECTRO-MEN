-- ============================================================================
-- ELECTRO-MEN : Persistance durable Académie, app_contents, audit & Storage
-- Projet Supabase vérifié : Electromen_bf (schéma public)
-- Date : 2026-12-22
--
-- RÈGLE IMPÉRATIVE :
--   * STRICTEMENT ADDITIF ET IDEMPOTENT (IF NOT EXISTS / CREATE OR REPLACE / DO $$)
--   * AUCUN DROP, AUCUN TRUNCATE, AUCUN DELETE
--   * Ne supprime et ne réinitialise aucune donnée existante
--   * S'aligne sur les 3 tables réelles : academy_settings, app_contents, academy_audit_log
-- ============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- 1) Vérification additive des colonnes de public.academy_settings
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

-- Ligne par défaut non destructive (NE MODIFIE PAS la ligne si elle existe déjà)
INSERT INTO public.academy_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- 2) Droits & RLS cohérentes sur public.academy_settings, app_contents et academy_audit_log
DO $$
DECLARE
  tbl text;
  policy_name text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['academy_settings', 'app_contents', 'academy_audit_log'] LOOP
    IF to_regclass(format('public.%I', tbl)) IS NULL THEN
      RAISE NOTICE 'Table public.% absente — ignorée sans erreur.', tbl;
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);

    IF tbl IN ('academy_settings', 'app_contents') THEN
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO anon, authenticated', tbl);
      EXECUTE format('GRANT INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', tbl);

      policy_name := format('electromen_%s_persist_select', tbl);
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = tbl AND policyname = policy_name
      ) THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR SELECT TO anon, authenticated USING (true)',
          policy_name, tbl
        );
      END IF;

      policy_name := format('electromen_%s_persist_insert', tbl);
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = tbl AND policyname = policy_name
      ) THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (true)',
          policy_name, tbl
        );
      END IF;

      policy_name := format('electromen_%s_persist_update', tbl);
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = tbl AND policyname = policy_name
      ) THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (true) WITH CHECK (true)',
          policy_name, tbl
        );
      END IF;
    ELSE
      -- academy_audit_log : lecture/insertion réservées aux comptes authentifiés
      EXECUTE format('GRANT SELECT, INSERT ON TABLE public.%I TO authenticated', tbl);

      policy_name := 'electromen_academy_audit_log_persist_select';
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = tbl AND policyname = policy_name
      ) THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)',
          policy_name, tbl
        );
      END IF;

      policy_name := 'electromen_academy_audit_log_persist_insert';
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = tbl AND policyname = policy_name
      ) THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (true)',
          policy_name, tbl
        );
      END IF;
    END IF;
  END LOOP;
END $$;

-- 3) Bucket Supabase Storage réel : electromen-image (idempotent)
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

-- 4) Publication Realtime idempotente sur academy_settings & app_contents
DO $$
DECLARE
  tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY ARRAY['academy_settings', 'app_contents'] LOOP
      IF to_regclass(format('public.%I', tbl)) IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      END IF;
    END LOOP;
  END IF;
END $$;

-- 5) Recharger le cache PostgREST immédiatement
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- VÉRIFICATION FINALE (LECTURE SEULE — décommentez pour contrôler)
-- ============================================================================
-- SELECT id, hero_title, hero_image_url, updated_by, updated_at
-- FROM public.academy_settings
-- WHERE id = 'default';
--
-- SELECT table_name, column_name, data_type
-- FROM information_schema.columns
-- WHERE table_schema = 'public'
--   AND table_name IN ('academy_settings', 'app_contents', 'academy_audit_log')
-- ORDER BY table_name, ordinal_position;
