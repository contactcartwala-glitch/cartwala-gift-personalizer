import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
const route = fs.readFileSync("app/routes/app.print-files.tsx", "utf8");
const helpers = route.slice(route.indexOf("const originalAssetUrl ="), route.indexOf("const documentSize ="));
const component = route.slice(route.indexOf("export default function PrintFilesPage"), route.indexOf("export const headers")).replace("export default ", "");
const js = ts.transpileModule(helpers + component, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React
}}).outputText;
const preview = "https://cdn.shopify.com/preview.png", first = "https://cdn.shopify.com/first.jpg",
  second = "https://cdn.shopify.com/second.webp", processed = "https://cdn.shopify.com/cutout.png";
const printed = { i:"1", l:"Left", treatment:"printed" }, cutout = { i:"2", l:"Right", treatment:"cutout" };
function setup(photos, attrs, lightingGift = true) {
  const design = { p:photos, t:[{v:"Sample", x:50,y:50,z:30}], o:"",r:"1:1" };
  const item = {lightingGift, orderName:"#sample", productTitle:"Sample", createdAt:"2026-12-01",
    quantity:1, lineItemId:"1", giftConfig:{photoFields:photos}, attributes:Object.entries({
      "_Cartwala Design JSON":JSON.stringify(design), ...attrs
    }).map(([key,value])=>({key,value}))};
  const ctx = vm.createContext({React, URL, useState:React.useState, useMemo:React.useMemo,
    useLoaderData:()=>({items:[item],signatureOrders:[],designs:{}})});
  vm.runInContext(js,ctx);
  return { html:renderToStaticMarkup(React.createElement(ctx.PrintFilesPage)), ctx, design };
}
test("text-only lamp has distinct saved, print PNG and editable PSD controls",()=>{
  const {html}=setup([],{"_Personalised Preview":preview,"_Cartwala Original stray":first});
  for(const label of ["Download Saved Preview","Download PNG","Download PSD"])assert.ok(html.includes(label));
  assert.doesNotMatch(html,/Download Original Photo/);
});
test("separate originals for single and multiple slots; never return a processed file as an original",()=>{
  const attrs={"_Cartwala Original 1":first,"_Cartwala Source 1":first,"_Cartwala Original 2":second,"_Cartwala Source 2":processed};
  for(const photos of [[printed],[printed,cutout]]){
    const {html,ctx,design}=setup(photos,attrs);
    assert.deepEqual(Array.from(ctx.lightingOriginals(design,true,attrs),x=>x.url),[first,second].slice(0,photos.length));
    assert.equal((html.match(/Download Original Photo/g)||[]).length,photos.length);
  }
  for(const orig of ["",processed+"?v=1"]){
    const {html}=setup([cutout],{"_Cartwala Original 2":orig,"_Cartwala Source 2":processed});
    assert.match(html,/Original photo unavailable/);assert.match(html,/Saved preview unavailable/);
    assert.doesNotMatch(html,/Download Original Photo|Download Saved Preview/);
  }
  assert.doesNotMatch(setup([printed],attrs,false).html,/Download Original Photo|Saved preview unavailable/);
});
test("saved image downloads preserve bytes and detect the image format",async()=>{
  const {ctx}=setup([],{});const bytes=Uint8Array.of(255,216,255,224,1,2,3);
  ctx.assetUrl=u=>u;ctx.fetch=async u=>{assert.equal(u,first);return new Response(bytes)};
  let output;ctx.downloadBlob=async(b,n)=>{output={bytes:new Uint8Array(await b.arrayBuffer()),n}};
  await ctx.downloadLightingImage(first,"original-1");assert.deepEqual(output,{bytes,n:"original-1.jpg"});
  ctx.fetch=async()=>new Response("invalid");await assert.rejects(ctx.downloadLightingImage(first,"original-1"),/supported image/);
});
