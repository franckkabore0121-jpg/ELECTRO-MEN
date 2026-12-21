-- ============================================================================
-- ELECTRO-MEN — Migration additive non destructive
-- Objectif :
--   1. Ajouter le support du drapeau pays (`country_code`, `country`, `flag`)
--      sur les produits et les boutiques.
--   2. Ajouter les colonnes de suppression logique (`deleted_at`, `is_deleted`)
--      sur `products`, `boutiques` et `courses`.
--   3. Ajouter des index partiels pour accélérer les requêtes actives.
--   4. Renforcer les politiques RLS de manière non destructive et activer
--      Supabase Realtime sur les tables clés.
--
-- IMPORTANT : Aucune commande DROP, TRUNCATE ou DELETE massif.
-- Toutes les données existantes (produits, commandes, utilisateurs,
-- boutiques, formations) sont strictement préservées.
-- ============================================================================

-- 1) Colonnes additives sur public.products
ALTER TABLE IF EXISTS public.products
  ADD COLUMN IF NOT EXISTS country_code TEXT,
  ADD COLUMN IF NOT EXISTS country TEXT,
  ADD COLUMN IF NOT EXISTS flag TEXT,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false;

-- 2) Colonnes additives sur public.boutiques
ALTER TABLE IF EXISTS public.boutiques
  ADD COLUMN IF NOT EXISTS country_code TEXT,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false;

-- 3) Colonnes additives sur public.courses
ALTER TABLE IF EXISTS public.courses
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false;

-- 4) Index partiels non destructifs (lectures rapides hors éléments supprimés)
CREATE INDEX IF NOT EXISTS idx_products_active_not_deleted
  ON public.products (category)
  WHERE is_deleted = false AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_boutiques_active_not_deleted
  ON public.boutiques (category)
  WHERE is_deleted = false AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_courses_active_not_deleted
  ON public.courses (domain, status)
  WHERE is_deleted = false AND deleted_at IS NULL;

-- 5) Politiques RLS non destructives pour filtrer les éléments supprimés en lecture
--    et permettre la persistance des mises à jour/suppressions autorisées.
DO $$
BEGIN
  IF to_regclass('public.products') IS NOT NULL THEN
    ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'products'
        AND policyname = 'electromen_products_select_visible'
    ) THEN
      CREATE POLICY electromen_products_select_visible
        ON public.products
        FOR SELECT
        USING (COALESCE(is_deleted, false) = false AND deleted_at IS NULL);
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'products'
        AND policyname = 'electromen_products_auth_update'
    ) THEN
      CREATE POLICY electromen_products_auth_update
        ON public.products
        FOR UPDATE
        TO authenticated
        USING (true)
        WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'products'
        AND policyname = 'electromen_products_auth_delete'
    ) THEN
      CREATE POLICY electromen_products_auth_delete
        ON public.products
        FOR DELETE
        TO authenticated
        USING (true);
    END IF;
  END IF;

  IF to_regclass('public.boutiques') IS NOT NULL THEN
    ALTER TABLE public.boutiques ENABLE ROW LEVEL SECURITY;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'boutiques'
        AND policyname = 'electromen_boutiques_select_visible'
    ) THEN
      CREATE POLICY electromen_boutiques_select_visible
        ON public.boutiques
        FOR SELECT
        USING (COALESCE(is_deleted, false) = false AND deleted_at IS NULL);
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'boutiques'
        AND policyname = 'electromen_boutiques_auth_update'
    ) THEN
      CREATE POLICY electromen_boutiques_auth_update
        ON public.boutiques
        FOR UPDATE
        TO authenticated
        USING (true)
        WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'boutiques'
        AND policyname = 'electromen_boutiques_auth_delete'
    ) THEN
      CREATE POLICY electromen_boutiques_auth_delete
        ON public.boutiques
        FOR DELETE
        TO authenticated
        USING (true);
    END IF;
  END IF;

  IF to_regclass('public.courses') IS NOT NULL THEN
    ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'courses'
        AND policyname = 'electromen_courses_select_visible'
    ) THEN
      CREATE POLICY electromen_courses_select_visible
        ON public.courses
        FOR SELECT
        USING (COALESCE(is_deleted, false) = false AND deleted_at IS NULL);
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'courses'
        AND policyname = 'electromen_courses_auth_update'
    ) THEN
      CREATE POLICY electromen_courses_auth_update
        ON public.courses
        FOR UPDATE
        TO authenticated
        USING (true)
        WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'courses'
        AND policyname = 'electromen_courses_auth_delete'
    ) THEN
      CREATE POLICY electromen_courses_auth_delete
        ON public.courses
        FOR DELETE
        TO authenticated
        USING (true);
    END IF;
  END IF;
END $$;

-- 6) Activer la publication Supabase Realtime sur les tables clés (sans erreur si déjà ajoutées)
DO $$
DECLARE
  tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY ARRAY['products', 'boutiques', 'courses', 'academy_settings'] LOOP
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

-- 7) Rafraîchir le cache PostgREST pour prise en compte immédiate des nouvelles colonnes
NOTIFY pgrst, 'reload schema';
