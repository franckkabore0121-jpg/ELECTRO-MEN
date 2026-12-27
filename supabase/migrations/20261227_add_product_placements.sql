-- Additive, idempotent migration: product placement flags for Website & Mobile App
-- plus optional manual WhatsApp contact number per product.
DO $$
BEGIN
  IF to_regclass('public.products') IS NOT NULL THEN
    ALTER TABLE public.products
      ADD COLUMN IF NOT EXISTS is_carousel boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS is_seen_section boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS is_discover boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS is_promo boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS is_more_choice boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS app_flash boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS app_new boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS app_featured boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS whatsapp_number text;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
