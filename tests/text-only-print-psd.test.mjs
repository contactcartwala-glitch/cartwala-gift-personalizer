import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";
import { createCanvas, Image } from "@napi-rs/canvas";
import { initializeCanvas, readPsd, writePsd } from "ag-psd";

initializeCanvas(createCanvas);
const route = fs.readFileSync("app/routes/app.print-files.tsx", "utf8");
const part = (start, end) => route.slice(route.indexOf(start), route.indexOf(end));
const source = part("const originalAssetUrl =", "const canvasBlob =") +
  part("async function downloadPsd", "export default function PrintFilesPage")
    .replace('await import("ag-psd")', "psd");
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const text = { x: 50, y: 30, z: 80, f: "Arial", q: "center", b: true, w: 60, h: 20, c: "#fff2bc", a: 0 };
const overlay = createCanvas(120, 100);
overlay.getContext("2d").fillRect(0, 0, 120, 100);
const design = { v: 1, r: "6:5", o: overlay.toDataURL(), p: [], t: [
  { ...text, l: "Name", v: "Sample" }, { ...text, l: "Date", v: "01.01", y: 60, a: -3, c: "#00ff00" },
] };
function harness() {
  let output;
  const ctx = vm.createContext({ document: { createElement: () => createCanvas(1, 1) }, Image,
    orderedPrintSize: () => ({ width: 240, height: 200 }), psd: { writePsd }, Blob, Uint8Array,
    downloadBlob: async (blob) => { output = await blob.arrayBuffer(); } });
  vm.runInContext(js, ctx);
  return { ctx, output: () => output };
}
test("editable text-only PSD includes overlay, text values and saved rotation", async () => {
  const { ctx, output } = harness();
  await ctx.downloadPsd({ orderName: "Test", productTitle: "Lamp", config: null, giftConfig: { photoFields: [] },
    attributes: [{ key: "_Cartwala Design JSON", value: JSON.stringify(design) }] });
  const decoded = readPsd(output(), { skipLayerImageData: true, skipCompositeImageData: true });
  assert.deepEqual(decoded.children.map(l => l.name), ["Template / Overlay", "Name", "Date"]);
  assert.deepEqual(decoded.children.slice(1).map(l => l.text.text), ["Sample", "01.01"]);
  const date = decoded.children[2];
  assert.ok(Math.abs(date.text.transform[1] - Math.sin(-3 * Math.PI / 180)) < 0.000001);
  assert.ok(date.text.transform.every(Number.isFinite));
  assert.equal(date.text.style.fillColor.g, 255);
});
test("preview-only, unknown config, configured or missing photos and incomplete text stay ineligible", () => {
  const { ctx } = harness();
  for (const config of [null, {}, { photoFields: [{}] }]) assert.equal(ctx.hasExactTextArtwork(design, true, config), false);
  const empty = { photoFields: [] };
  assert.equal(ctx.hasExactTextArtwork(design, false, empty), false);
  for (const change of [{ t: [] }, { p: [{ i: "photo" }] }, { t: [{ v: "incomplete" }] }])
    assert.equal(ctx.hasExactTextArtwork({ ...design, ...change }, true, empty), false);
  assert.equal(ctx.hasExactTextArtwork({ ...design, o: "" }, true, { ...empty, overlayUrl: design.o }), false);
});
