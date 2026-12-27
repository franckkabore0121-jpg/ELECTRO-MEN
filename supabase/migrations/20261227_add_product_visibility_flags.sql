-- ============================================================================
-- ELECTRO-MEN : Colonnes de visibilité Site Web / Application Mobile
-- Date : 2026-12-27
--
-- OBJECTIF :
--   Ajouter show_on_web et show_on_app (booléens, TRUE par défaut) sur
--   public.products de façon strictement additive et idempotente, avec index
--   de filtrage et rechargement du cache schéma PostgREST.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.products') IS NOT NULL THEN
    ALTER TABLE public.products
      ADD COLUMN IF NOT EXISTS show_on_web boolean NOT NULL DEFAULT true,
      ADD COLUMN IF NOT EXISTS show_on_app boolean NOT NULL DEFAULT true;

    CREATE INDEX IF NOT EXISTS idx_products_show_on_web
      ON public.products (show_on_web);

    CREATE INDEX IF NOT EXISTS idx_products_show_on_app
      ON public.products (show_on_app);
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
