import { describe,it,expect } from "vitest";
import { themeKeys } from "../shared/store-themes";
import { themes, previewLook, previewQuery, preset, savedLook } from "../src/live/storefront/themes";

describe("Seller theme selection", () => {
  it("keeps the accent of existing stores", () => {
    expect(savedLook(undefined,{accent:"#112233"})).toEqual({...preset("atelier"),accent:"#112233"});
  });
  it("round-trips customized previews without editing the presets", () => {
    expect(themeKeys).toHaveLength(6);
    for (const key of themeKeys) {
      const draft = preset(key);
      draft.accent = "#abcd12";
      draft.options.pattern = !draft.options.pattern;
      draft.options.compact = !draft.options.compact;
      expect(previewLook("?" + previewQuery(draft))).toEqual(draft);
      expect(draft.options).not.toEqual(themes[key].options);
    }
  });
  it("uses safe defaults for unknown options", () => {
    expect(previewLook("?theme=nope&color=bad&photo=nope")).toEqual(preset("atelier"));
    expect(previewLook("?category=Kebaya")).toBeNull();
  });
});
