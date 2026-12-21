-- ============================================================================
-- ELECTRO-MEN : Migration additive pour la gestion complète de la page Académie / Formations
-- Date : 2026-12-21
-- Sécurité & préservation des données :
--   * STRICTEMENT ADDITIVE (AUCUN DELETE, TRUNCATE, DROP ou réinitialisation)
--   * Conserve intégralement les formations, inscriptions et paramètres existants
--   * Idempotente (peut être ré-exécutée sans erreur)
-- ============================================================================

-- 1. Table de configuration globale de la page Académie (Hero, domaines, état vide, CTA, trace)
CREATE TABLE IF NOT EXISTS public.academy_settings (
  id text PRIMARY KEY,
  hero_title text NOT NULL DEFAULT 'ELECTRO-MEN ACADÉMIQUE',
  hero_subtitle text NOT NULL DEFAULT 'Formation pratique : apprendre avec des livrables et des compétences concrètes.',
  hero_image_url text,
  hero_animation text NOT NULL DEFAULT 'gold-shimmer'
    CHECK (hero_animation IN ('floating', 'parallax', 'gold-shimmer', 'none')),
  hero_cta jsonb NOT NULL DEFAULT jsonb_build_object(
    'enabled', false,
    'label', 'Découvrir nos formations',
    'actionType', 'enroll',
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

-- Colonnes additives si la table academy_settings existait déjà d'une version antérieure
ALTER TABLE public.academy_settings
  ADD COLUMN IF NOT EXISTS domains jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS empty_state_title text NOT NULL DEFAULT 'Aucune formation publiée pour le moment',
  ADD COLUMN IF NOT EXISTS empty_state_message text NOT NULL DEFAULT 'Nos prochains programmes pratiques en Informatique, Électronique et Électrotechnique seront publiés ici très bientôt.';

-- Initialisation non destructive de la ligne de configuration par défaut
INSERT INTO public.academy_settings (
  id,
  hero_title,
  hero_subtitle,
  hero_animation,
  domains,
  empty_state_title,
  empty_state_message
)
VALUES (
  'default',
  'ELECTRO-MEN ACADÉMIQUE',
  'Formation pratique : apprendre avec des livrables et des compétences concrètes.',
  'gold-shimmer',
  jsonb_build_array(
    jsonb_build_object(
      'id', 'informatique',
      'label', 'Informatique',
      'description', 'Développement, réseaux, bureautique et systèmes numériques.',
      'isActive', true,
      'categories', jsonb_build_array('Réseaux & Télécoms', 'Développement Web', 'Maintenance Informatique', 'Bureautique & Data')
    ),
    jsonb_build_object(
      'id', 'electronique',
      'label', 'Électronique',
      'description', 'Conception de circuits, microcontrôleurs, IoT et réparation.',
      'isActive', true,
      'categories', jsonb_build_array('Électronique embarquée', 'Arduino & IoT', 'Réparation cartes', 'Capteurs & Mesures')
    ),
    jsonb_build_object(
      'id', 'electrotechnique',
      'label', 'Électrotechnique',
      'description', 'Installations électriques, énergie solaire, automatismes et puissance.',
      'isActive', true,
      'categories', jsonb_build_array('Énergie Solaire', 'Installations Bâtiment', 'Automatismes Industriels', 'Maintenance Électrique')
    )
  ),
  'Aucune formation publiée pour le moment',
  'Nos prochains programmes pratiques en Informatique, Électronique et Électrotechnique seront publiés ici très bientôt.'
)
ON CONFLICT (id) DO NOTHING;

-- Activation RLS non destructive sur academy_settings
ALTER TABLE public.academy_settings ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'academy_settings'
      AND policyname = 'academy_settings_public_read'
  ) THEN
    CREATE POLICY academy_settings_public_read
      ON public.academy_settings
      FOR SELECT
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'academy_settings'
      AND policyname = 'academy_settings_authenticated_write'
  ) THEN
    CREATE POLICY academy_settings_authenticated_write
      ON public.academy_settings
      FOR ALL
      TO authenticated
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

-- 2. Colonnes additives sur public.courses (aucune colonne existante modifiée ou supprimée)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'courses'
  ) THEN
    ALTER TABLE public.courses
      ADD COLUMN IF NOT EXISTS summary text,
      ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'FCFA',
      ADD COLUMN IF NOT EXISTS prerequisites jsonb NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS deliverables jsonb NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS cta jsonb,
      ADD COLUMN IF NOT EXISTS display_order integer NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
      ADD COLUMN IF NOT EXISTS updated_by text,
      ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

    CREATE INDEX IF NOT EXISTS idx_courses_domain_display_order
      ON public.courses (domain, display_order);
  END IF;
END $$;
