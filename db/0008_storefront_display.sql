ALTER TABLE store_settings
  ADD COLUMN category_icons jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN banners jsonb NOT NULL DEFAULT '[]';
