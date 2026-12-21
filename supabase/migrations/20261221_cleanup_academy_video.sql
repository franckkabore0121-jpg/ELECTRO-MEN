-- ============================================================================
-- ELECTRO-MEN — Nettoyage ciblé (COMMENTÉ) de la vidéo Académie / Formations
-- ============================================================================
-- GARDE-FOUS :
--   * AUCUN DROP TABLE, TRUNCATE ou DELETE massif.
--   * Ne touche NI aux produits, NI aux commandes, NI aux utilisateurs/admins,
--     NI aux paramètres de la boutique.
--   * Chaque requête ci-dessous est volontairement COMMENTÉE pour vérification
--     avant exécution manuelle dans l'éditeur SQL Supabase.
-- ============================================================================

-- 1. Vider uniquement l'URL de la vidéo promo dans academy_settings (si la table existe)
-- SELECT id, formations_video_url FROM public.academy_settings;
-- UPDATE public.academy_settings
-- SET formations_video_url = NULL, updated_at = now()
-- WHERE formations_video_url ILIKE '%electromen-hero.mp4%';

-- 2. Inspecter d'éventuelles formations contenant encore la vidéo locale par défaut
-- SELECT id, title, video_url, status FROM public.courses
-- WHERE video_url ILIKE '%electromen-hero.mp4%';

-- 3. (Optionnel) Retirer uniquement la vidéo locale par défaut sur public.courses
-- UPDATE public.courses
-- SET video_url = NULL, updated_at = now()
-- WHERE video_url ILIKE '%electromen-hero.mp4%';

-- 4. (Optionnel) Inspecter d'éventuels cours fictifs / de test AVANT toute action manuelle
-- SELECT id, title, domain, status, created_at FROM public.courses ORDER BY created_at DESC;
-- (Aucune suppression automatique n'est effectuée afin de préserver les vraies formations.)
