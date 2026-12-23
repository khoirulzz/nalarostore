export const MAX_SKUS = 500;
export const MAX_VARIANT_GROUPS = 4;

export type VariantChoice = { id: string; label: string; image_url?: string | null };
export type VariantGroup = { id: string; name: string; options: VariantChoice[] };
export type Selection = Record<string, string>;

export function combinationKey(ids: readonly string[]) {
  return [...ids].sort().join(",");
}

export function combinationLabel(groups: VariantGroup[], ids: readonly string[]) {
  return groups.map(group => group.options.find(option => ids.includes(option.id))?.label)
    .filter(Boolean).join(" / ") || "Default";
}

export function combinationPhoto(groups: VariantGroup[], ids: readonly string[]) {
  return groups.flatMap(group => group.options).find(option => ids.includes(option.id) && option.image_url)?.image_url;
}

export function variantGroupsFor(
  groups: VariantGroup[] | null | undefined,
  variants: { id?: string; option_label: string }[],
): VariantGroup[] {
  if (groups) return groups;
  if (!variants.length || (variants.length === 1 && variants[0].option_label === "Default")) return [];
  return [{
    id: "legacy",
    name: "Pilihan produk",
    options: variants.flatMap(variant => variant.id ? [{ id: variant.id, label: variant.option_label }] : []),
  }];
}

export function optionIds(variant: { id?: string; option_ids?: string[] | null }, groups: VariantGroup[]) {
  return variant.option_ids ?? (groups[0]?.id === "legacy" && variant.id ? [variant.id] : []);
}

export function compatible<T extends { id?: string; option_ids?: string[] | null }>(
  variants: T[], groups: VariantGroup[], selection: Selection,
) {
  return variants.filter(variant => {
    const ids = optionIds(variant, groups);
    return groups.every(group => !selection[group.id] || ids.includes(selection[group.id]));
  });
}
