-- ============================================================================
-- ELECTRO-MEN : Alignement STRICT sur le schéma réel de siteSupabase
-- Date : 2026-12-23
--
-- Basé sur le résultat réel de information_schema.columns :
--   * academy_settings      : id, domains, updated_at, empty_state_message
--                             (+ ajouts hero_title, hero_subtitle, hero_image_url,
--                              hero_animation, hero_cta_hidden, payload)
--   * app_contents          : id, section, payload, updated_at
--   * categories            : id (uuid), name, slug, display_order, created_at
--   * courses               : id, title, description, domain, category, price, duration
--                             (+ ajouts payload, updated_at)
--   * investment_operations : id (uuid), title, reference, domain, category, status, target
--                             (+ ajouts payload, updated_at)
--   * products              : id (uuid), sku, name, brand, category_id, price_fcfa
--
-- STRICTEMENT ADDITIF ET IDEMPOTENT (aucun DROP, TRUNCATE, DELETE).
-- ============================================================================

-- 1) public.academy_settings
ALTER TABLE public.academy_settings
  ADD COLUMN IF NOT EXISTS hero_title text NOT NULL DEFAULT 'ELECTRO-MEN ACADÉMIQUE',
  ADD COLUMN IF NOT EXISTS hero_subtitle text NOT NULL DEFAULT 'Formation pratique : apprendre avec des livrables et des compétences concrètes.',
  ADD COLUMN IF NOT EXISTS hero_image_url text,
  ADD COLUMN IF NOT EXISTS hero_animation text NOT NULL DEFAULT 'gold-shimmer',
  ADD COLUMN IF NOT EXISTS hero_cta_hidden boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb;

INSERT INTO public.academy_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- 2) public.courses
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 3) public.investment_operations
ALTER TABLE public.investment_operations
  ADD COLUMN IF NOT EXISTS reference text,
  ADD COLUMN IF NOT EXISTS domain text,
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS status text,
  ADD COLUMN IF NOT EXISTS target numeric,
  ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 4) Index optionnel non destructif pour accélérer la réconciliation par référence / slug
CREATE INDEX IF NOT EXISTS idx_investment_operations_reference
  ON public.investment_operations (reference);

CREATE INDEX IF NOT EXISTS idx_categories_slug
  ON public.categories (slug);

-- 5) Recharger immédiatement le cache PostgREST
NOTIFY pgrst, 'reload schema';
