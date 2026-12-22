import { icons } from "../../../shared/category-icons";

export function autoIcon(name: string) {
  const key = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
  if (!name) return "semua";
  return (
    icons.find((i) => i === key) ??
    icons
      .filter((i) => i !== "semua" && ("-" + key + "-").includes("-" + i + "-"))
      .sort((a, b) => b.length - a.length)[0] ??
    "hadiah"
  );
}

export function CategoryArt({
  name,
  icon,
}: {
  name: string;
  icon?: string | null;
}) {
  const id = icon && icons.includes(icon) ? icon : autoIcon(name);
  return (
    <svg aria-hidden="true" viewBox="0 0 64 64" width="38" height="38">
      <use href={"/images/categories.svg#" + id} width="64" height="64" />
    </svg>
  );
}
