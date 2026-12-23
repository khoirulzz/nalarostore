import { initialVariantDraft, reconcileVariantGroups, variantSubmission } from "../src/live/VariantBuilder";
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
    expect(variantGroupsFor(null,[{id:"a",option_label:"Black / M"},{id:"b",option_label:"White / L"}])[0].options).toEqual([{id:"a",label:"Black / M"},{id:"b",label:"White / L"}]);
  });
});

it("keeps original SKU, stock, and photo when new dimensions are filled in any order", () => {
  const product = {
    id:"p1",slug:"p1",name:"Old product",description:"",price_idr:1000,category:"Produk",
    primary_image_url:null,status:"active" as const,
    variants:[{id:"v1",sku:"OLD",option_label:"Default",price_override_idr:2000,stock_qty:14,status:"active" as const,image_url:"old.webp"}],
  };
  const draft = initialVariantDraft(product, false);
  const empty = {...draft,groups:[{id:"first",name:"First",options:[]},{id:"second",name:"Second",options:[]}]};
  const partly = reconcileVariantGroups(empty,[empty.groups[0],{...empty.groups[1],options:[{id:"x",label:"X"},{id:"y",label:"Y"}]}])!;
  const expanded = reconcileVariantGroups(partly,[{...partly.groups[0],options:[{id:"z",label:"Z"}]},partly.groups[1]])!;
  expect(expanded.rows).toHaveLength(2);
  expect(expanded.rows[0]).toMatchObject({id:"v1",sku:"OLD",stock_qty:14,image_url:"old.webp"});
  expect(expanded.rows[1].stock_qty).toBe(0);
  expect(variantSubmission(expanded)[0]).not.toHaveProperty("stock_qty");
});

it("does not resurrect a saved excluded option when adding another group", () => {
  const draft = {
    groups: [{id:"color",name:"Color",options:[{id:"red",label:"Red"},{id:"black",label:"Black"}]}],
    rows: [{id:"sku",sku:"SKU",option_ids:["red"],option_label:"Red",price_override_idr:null,stock_qty:9,status:"active" as const}],
  };
  const expanded = reconcileVariantGroups(draft, [...draft.groups, {id:"size",name:"Size",options:[{id:"s",label:"S"},{id:"m",label:"M"}]}])!;
  expect(expanded.rows).toHaveLength(2);
  expect(expanded.rows.every(row => row.option_ids.includes("red"))).toBe(true);
  expect(expanded.rows[0].id).toBe("sku");
  expect(expanded.rows[1].stock_qty).toBe(0);
});
