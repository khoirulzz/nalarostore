ALTER TABLE products ADD COLUMN variant_groups jsonb
  CHECK (variant_groups IS NULL OR (jsonb_typeof(variant_groups)='array' AND jsonb_array_length(variant_groups)<=4));

ALTER TABLE product_variants
  ADD COLUMN option_ids uuid[] CHECK (option_ids IS NULL OR cardinality(option_ids)<=4),
  ADD COLUMN retired_at timestamptz;

CREATE UNIQUE INDEX idx_variant_combination
  ON product_variants(store_id, product_id, option_ids)
  WHERE option_ids IS NOT NULL AND retired_at IS NULL;
