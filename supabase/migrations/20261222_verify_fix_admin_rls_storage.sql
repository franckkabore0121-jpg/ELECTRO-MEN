-- ============================================================================
-- ELECTRO-MEN : Vérification & correction additive RLS / GRANTS / Storage
-- Date : 2026-12-22
-- Objectif :
--   1. Garantir que l'administrateur authentifié (`authenticated`) peut exécuter
--      REELLEMENT SELECT / INSERT / UPDATE / DELETE sur toutes les tables
--      Académique, Boutique et Investissement (zéro blocage RLS silencieux).
--   2. Garantir la lecture publique (`anon` + `authenticated`) en filtrant
--      strictement les lignes supprimées logiquement (`is_deleted`, `deleted_at`)
--      lorsque ces colonnes existent.
--   3. Garantir l'existence du bucket Supabase Storage utilisé par le serveur
--      (`media`, configurable via SUPABASE_STORAGE_BUCKET) et ses politiques
--      d'upload/modification/suppression pour les administrateurs authentifiés.
--   4. Conserver la compatibilité totale avec :
--        - 20261221_academy_management.sql
--        - 20261221_country_soft_delete_rls.sql
--
-- RÈGLE IMPÉRATIVE :
--   STRICTEMENT ADDITIVE ET IDEMPOTENTE (AUCUN DROP, TRUNCATE, DELETE).
--   Aucune donnée existante n'est supprimée ni réinitialisée.
-- ============================================================================

-- 1) Privilèges sur le schéma public
GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- 2) Politiques RLS + GRANTS sur les tables publiques (lecture publique filtrée,
--    écriture complète pour `authenticated`)
DO $$
DECLARE
  tbl text;
  has_is_deleted boolean;
  has_deleted_at boolean;
  select_expr text;
  policy_prefix text;
  public_tables text[] := ARRAY[
    'academy_settings',
    'courses',
    'products',
    'boutiques',
    'investment_operations',
    'investor_activities',
    'investor_documents'
  ];
BEGIN
  FOREACH tbl IN ARRAY public_tables LOOP
    IF to_regclass(format('public.%I', tbl)) IS NULL THEN
      RAISE NOTICE 'Table public.% absente — ignorée sans erreur.', tbl;
      CONTINUE;
    END IF;

    policy_prefix := format('electromen_%s', tbl);

    -- Droits SQL explicites (indispensables si PostgREST renvoie 42501)
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO anon, authenticated', tbl);
    EXECUTE format('GRANT INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', tbl);

    -- Activation RLS non destructive
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);

    -- Détecter dynamiquement les colonnes de suppression logique
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'is_deleted'
    ) INTO has_is_deleted;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'deleted_at'
    ) INTO has_deleted_at;

    IF has_is_deleted AND has_deleted_at THEN
      select_expr := 'COALESCE(is_deleted, false) = false AND deleted_at IS NULL';
    ELSIF has_is_deleted THEN
      select_expr := 'COALESCE(is_deleted, false) = false';
    ELSIF has_deleted_at THEN
      select_expr := 'deleted_at IS NULL';
    ELSE
      select_expr := 'true';
    END IF;

    -- SELECT public (hors éléments supprimés logiquement)
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = tbl
        AND policyname = policy_prefix || '_v2_select_visible'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO anon, authenticated USING (%s)',
        policy_prefix || '_v2_select_visible',
        tbl,
        select_expr
      );
    END IF;

    -- SELECT complet pour authenticated (nécessaire pour .update().select() et vérif d'existence)
    IF has_is_deleted OR has_deleted_at THEN
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = tbl
          AND policyname = policy_prefix || '_v2_auth_select_all'
      ) THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)',
          policy_prefix || '_v2_auth_select_all',
          tbl
        );
      END IF;
    END IF;

    -- INSERT pour authenticated
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = tbl
        AND policyname = policy_prefix || '_v2_auth_insert'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (true)',
        policy_prefix || '_v2_auth_insert',
        tbl
      );
    END IF;

    -- UPDATE pour authenticated
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = tbl
        AND policyname = policy_prefix || '_v2_auth_update'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (true) WITH CHECK (true)',
        policy_prefix || '_v2_auth_update',
        tbl
      );
    END IF;

    -- DELETE réel pour authenticated
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = tbl
        AND policyname = policy_prefix || '_v2_auth_delete'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (true)',
        policy_prefix || '_v2_auth_delete',
        tbl
      );
    END IF;
  END LOOP;
END $$;

-- 3) Table des inscriptions aux formations (si présente dans Supabase)
--    Accès complet réservé à `authenticated` (pas de lecture publique anon).
DO $$
BEGIN
  IF to_regclass('public.course_enrollments') IS NOT NULL THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.course_enrollments TO authenticated;
    ALTER TABLE public.course_enrollments ENABLE ROW LEVEL SECURITY;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'course_enrollments'
        AND policyname = 'electromen_course_enrollments_v2_auth_all'
    ) THEN
      CREATE POLICY electromen_course_enrollments_v2_auth_all
        ON public.course_enrollments
        FOR ALL
        TO authenticated
        USING (true)
        WITH CHECK (true);
    END IF;
  END IF;
END $$;

-- 4) Supabase Storage : bucket 'media' (DEFAULT_STORAGE_BUCKET dans server/supabaseStorage.ts)
--    Si vous utilisez un autre nom via SUPABASE_STORAGE_BUCKET, dupliquez ce bloc avec votre nom.
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public)
    VALUES ('media', 'media', true)
    ON CONFLICT (id) DO NOTHING;
  END IF;

  IF to_regclass('storage.objects') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'storage'
        AND tablename = 'objects'
        AND policyname = 'electromen_media_public_read'
    ) THEN
      CREATE POLICY electromen_media_public_read
        ON storage.objects
        FOR SELECT
        TO anon, authenticated
        USING (bucket_id = 'media');
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'storage'
        AND tablename = 'objects'
        AND policyname = 'electromen_media_auth_insert'
    ) THEN
      CREATE POLICY electromen_media_auth_insert
        ON storage.objects
        FOR INSERT
        TO authenticated
        WITH CHECK (bucket_id = 'media');
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'storage'
        AND tablename = 'objects'
        AND policyname = 'electromen_media_auth_update'
    ) THEN
      CREATE POLICY electromen_media_auth_update
        ON storage.objects
        FOR UPDATE
        TO authenticated
        USING (bucket_id = 'media')
        WITH CHECK (bucket_id = 'media');
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'storage'
        AND tablename = 'objects'
        AND policyname = 'electromen_media_auth_delete'
    ) THEN
      CREATE POLICY electromen_media_auth_delete
        ON storage.objects
        FOR DELETE
        TO authenticated
        USING (bucket_id = 'media');
    END IF;
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Droits insuffisants sur storage.objects : configurez les politiques du bucket media depuis le tableau de bord Supabase (Storage > Policies).';
END $$;

-- 5) Publication Supabase Realtime (idempotente)
DO $$
DECLARE
  tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY ARRAY[
      'products',
      'boutiques',
      'courses',
      'academy_settings',
      'investment_operations',
      'investor_activities',
      'investor_documents'
    ] LOOP
      IF to_regclass(format('public.%I', tbl)) IS NOT NULL AND NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      END IF;
    END LOOP;
  END IF;
END $$;

-- 6) Recharger immédiatement le cache PostgREST
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- REQUÊTES DE DIAGNOSTIC (LECTURE SEULE — décommentez pour vérifier)
-- ============================================================================
-- SELECT tablename, policyname, roles, cmd, qual, with_check
-- FROM pg_policies
-- WHERE schemaname IN ('public', 'storage')
--   AND tablename IN ('academy_settings', 'courses', 'course_enrollments', 'products', 'boutiques', 'investment_operations', 'investor_activities', 'investor_documents', 'objects')
-- ORDER BY schemaname, tablename, cmd, policyname;
--
-- SELECT table_name, grantee, privilege_type
-- FROM information_schema.role_table_grants
-- WHERE table_schema = 'public'
--   AND table_name IN ('academy_settings', 'courses', 'course_enrollments', 'products', 'boutiques', 'investment_operations', 'investor_activities', 'investor_documents')
--   AND grantee IN ('anon', 'authenticated')
-- ORDER BY table_name, grantee, privilege_type;
--
-- SELECT id, name, public, file_size_limit, allowed_mime_types
-- FROM storage.buckets
-- ORDER BY id;
