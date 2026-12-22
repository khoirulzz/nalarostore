export const themeKeys = ["atelier","rona","petik","pesta","sumbu","ruang"] as const;
export type ThemeKey = typeof themeKeys[number];
export const photoShapes = ["square","portrait","wide"] as const;
export type ThemeOptions = {
  photo: typeof photoShapes[number];
  compact: boolean;
  pattern: boolean;
};
export function themeKey(value: unknown): ThemeKey {
  return themeKeys.find(key=>key===value) ?? "atelier";
}
