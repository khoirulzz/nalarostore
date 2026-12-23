import { describe, expect, it } from "vitest";
import { compatible, combinationKey, combinationPhoto, variantGroupsFor } from "../shared/variants";

const groups = [
  {id:"color",name:"Warna",options:[{id:"black",label:"Hitam",image_url:"black.webp"},{id:"red",label:"Merah"}]},
  {id:"size",name:"Tinggi",options:[{id:"30",label:"30 cm"},{id:"33",label:"33 cm"}]},
  {id:"model",name:"Motor",options:[{id:"mio",label:"Mio"},{id:"vario",label:"Vario"}]},
];
const rows = [
  {id:"a",option_ids:["black","30","mio"],stock:0},
  {id:"b",option_ids:["black","33","vario"],stock:2},
  {id:"c",option_ids:["red","30","mio"],stock:3},
];
describe("variant compatibility", () => {
  it("matches all selected groups in any order with no extra query", () => {
    expect(compatible(rows, groups, {color:"black",model:"vario"}).map(row => row.id)).toEqual(["b"]);
    expect(compatible(rows, [...groups].reverse(), {model:"vario",color:"black"}).map(row => row.id)).toEqual(["b"]);
    expect(compatible(rows, groups, {color:"red",model:"vario"})).toEqual([]);
    expect(compatible(rows, groups, {color:"black"}).some(row => row.stock > 0)).toBe(true);
    expect(compatible(rows, groups, {color:"black",model:"mio"}).some(row => row.stock > 0)).toBe(false);
    expect(compatible([{...rows[0],stock:1},...rows.slice(1)], groups, {model:"mio",color:"black"}).some(row => row.stock > 0)).toBe(true);
  });
  it("uses option IDs for stable keys, images and old flat variants", () => {
    expect(combinationKey(["33","black","vario"])).toBe(combinationKey(["vario","black","33"]));
    expect(combinationPhoto(groups, rows[1].option_ids)).toBe("black.webp");
    expect(variantGroupsFor(null,[{id:"default",option_label:"Default"}])).toEqual([]);
    expect(variantGroupsFor(null,[{id:"a",option_label:"Black / M"}])[0].options).toEqual([{id:"a",label:"Black / M"}]);
  });
});
