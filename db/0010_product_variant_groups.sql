ALTER TABLE products ADD COLUMN variant_groups jsonb
  CHECK (variant_groups IS NULL OR (jsonb_typeof(variant_groups)='array' AND jsonb_array_length(variant_groups)<=4));

CREATE FUNCTION nalaro_canonical_variant_options(ids uuid[]) RETURNS uuid[]
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT ARRAY(SELECT DISTINCT option_id FROM unnest(ids) AS option_id ORDER BY option_id)
$$;

ALTER TABLE product_variants
  ADD COLUMN option_ids uuid[] CHECK (option_ids IS NULL OR (
    cardinality(option_ids)<=4 AND array_position(option_ids,NULL) IS NULL
    AND option_ids=nalaro_canonical_variant_options(option_ids)
  )),
  ADD COLUMN retired_at timestamptz;

CREATE UNIQUE INDEX idx_variant_combination
  ON product_variants(store_id, product_id, option_ids)
  WHERE option_ids IS NOT NULL AND retired_at IS NULL;
