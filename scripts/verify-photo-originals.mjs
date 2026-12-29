import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import * as crypto from "node:crypto";
import * as fflate from "fflate";
function load(path, deps = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText;
  new Function("exports", "require", code)(exports, (name) => {
    if (!deps[name]) throw new Error(name);
    return deps[name];
  });
  return exports;
}
const { readOriginalArchive, mergeOriginalArchives } = load(
  "app/lib/photo-original-zip.server.ts",
  { "node:crypto": crypto, fflate },
);
const { originalArchiveIds, originalsDeleteAfter } = load(
  "app/lib/photo-originals.ts",
);
const photo = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
    "base64",
  ),
);
const hash = crypto.createHash("sha256").update(photo).digest("hex");
const manifest = {
  version: 1,
  originals: [
    {
      file: "originals/photo-001.png",
      hash,
      originalName: "Customer Original.png",
    },
  ],
};
const archive = fflate.zipSync(
  {
    "originals/photo-001.png": photo,
    "original-manifest.json": fflate.strToU8(JSON.stringify(manifest)),
  },
  { level: 0 },
);
const originals = readOriginalArchive(archive);
assert.deepEqual(
  originals.files["originals/photo-001.png"],
  photo,
  "Original bytes never resized/recompressed",
);
const merged = readOriginalArchive(mergeOriginalArchives([archive, archive]));
assert.equal(
  merged.originals.length,
  1,
  "Same original once across all ZIP parts",
);
assert.deepEqual(merged.files[merged.originals[0].file], photo);
const tampered = fflate.zipSync({
  "originals/photo-001.png": photo,
  "original-manifest.json": fflate.strToU8(
    JSON.stringify({
      ...manifest,
      originals: [{ ...manifest.originals[0], hash: "0".repeat(64) }],
    }),
  ),
});
assert.throws(() => readOriginalArchive(tampered), /verification/);
const extra = fflate.zipSync({
  "originals/photo-001.png": photo,
  "unexpected.txt": fflate.strToU8("no"),
  "original-manifest.json": fflate.strToU8(JSON.stringify(manifest)),
});
assert.throws(() => readOriginalArchive(extra), /Unexpected/);
const id = "12345678-1234-1234-1234-123456789012";
assert.deepEqual(
  originalArchiveIds([
    { key: "_Cartwala Original archive 1", value: id },
    { key: "_Cartwala Original archive 2", value: id },
    { key: "_Cartwala Original archive 3", value: "invalid" },
  ]),
  [id],
);
const lastUsedAt = new Date("2026-10-14T00:00:00Z"),
  completedAt = new Date("2026-10-20T00:00:00Z");
assert.equal(
  originalsDeleteAfter({ lastUsedAt, orders: [{ completedAt: null }] }),
  null,
  "Incomplete order retained",
);
assert.equal(
  originalsDeleteAfter({
    lastUsedAt,
    orders: [{ completedAt }, { completedAt: null }],
  }),
  null,
  "Shared file retained while any order incomplete",
);
assert.equal(
  originalsDeleteAfter({ lastUsedAt, orders: [{ completedAt }] }).toISOString(),
  "2026-11-19T00:00:00.000Z",
);
assert.equal(
  originalsDeleteAfter({
    lastUsedAt: new Date("2026-11-01T00:00:00Z"),
    orders: [{ completedAt }],
  }).toISOString(),
  "2026-12-01T00:00:00.000Z",
  "Reused cart originals protected",
);
assert.equal(
  originalsDeleteAfter({ lastUsedAt, orders: [] }).toISOString(),
  "2026-11-13T00:00:00.000Z",
  "Abandoned original uploads expire after 30 days",
);
console.log(
  "Original byte preservation, hash integrity, ZIP deduplication and safe 30-day retention checks passed.",
);

const locations = load("app/lib/original-locations.server.ts", {
  "node:crypto": crypto, "./photo-original-zip.server": {readOriginalArchive}
});
const fileGid = "gid://shopify/GenericFile/123";
const current = "https://cdn.shopify.com/new.zip";
const previous = "https://cdn.shopify.com/old.zip";
const realFetch = globalThis.fetch;
const requests = [];
globalThis.fetch = async (url, init) => {
  requests.push(url);
  assert.equal(init.redirect,"error");
  return url === current ? new Response(new Uint8Array([80,75,3,4])) : new Response(null,{status:404});
};
const found = await locations.originalLocations([fileGid], async () => Response.json({data:{nodes:[
  {id:fileGid,url:current,fileStatus:"READY"},
  {id:"gid://shopify/GenericFile/777",url:current,fileStatus:"READY"}
]}}));
assert.equal(found.size,1);
assert.equal((await locations.downloadOriginal(previous,async()=>found.get(fileGid))).length,4);
assert.deepEqual(requests,[previous,current]);
await assert.rejects(locations.downloadOriginal("https://cdn.shopify.com.invalid/a",async()=> "http://cdn.shopify.com/b"));
assert.equal(requests.length,2);
async function auditFixture(reply, dryRun = true, expectedLookups = 1) {
  let writes = 0, lookups = 0;
  const forbidden = () => { writes++; throw Error("Unexpected write"); };
  const shop = "fixture", orderId = "gid://shopify/Order/99";
  const archives = [id, "expired", "held-again"].map((archiveId, i) => ({
    id: archiveId, shop, lastUsedAt, fileId: fileGid, url: current, deletedAt: null,
    orders: i === 1 ? [] : [{ archiveId, orderId: i ? orderId : "99", completedAt }],
  }));
  const admin = { graphql: async (query, { variables }) => {
    if (variables.ids) return Response.json({data:{nodes:[{id:fileGid,url:current,fileStatus:"READY"}]}});
    if (variables.id) {
      lookups++;
      assert.equal(variables.id, orderId);
      assert.match(query, /^query CartwalaOriginalRetentionOrder\(/);
      return { json: async () => reply };
    }
    return { json: async () => ({ data: { orders: {
      nodes: [{ id:"gid://shopify/Order/1", displayFulfillmentStatus:"OPEN",
        lineItems: { nodes:[{ customAttributes:[{ key:"_Cartwala Original archive 1", value:id }] }], pageInfo:{hasNextPage:false} } }],
      pageInfo:{hasNextPage:false}
    } } }) };
  }};
  const { cleanupPhotoOriginals } = load("app/lib/photo-original-retention.server.ts", {
    "../db.server": { default: {
      photoOriginalArchive: { findMany: async args => args.distinct ? [{shop}] : structuredClone(archives),
        updateMany: forbidden, update: forbidden },
      photoOriginalArchiveOrder: { upsert: forbidden }
    }},
    "../shopify.server": { unauthenticated: { admin: async () => ({admin}) } },
    "./photo-originals": { originalArchiveIds, originalsDeleteAfter },
    "./saved-print.server": {selectAssets: l=>l}, "./original-locations.server": locations
  });
  const result = await cleanupPhotoOriginals(dryRun, new Date("2027-01-01"));
  assert.equal(lookups, expectedLookups);
  assert.equal(writes, 0);
  assert.equal(result.deleted, 0);
  return result;
}
const missing = { data: { order: null } };
assert.deepEqual(await auditFixture(missing), { dryRun:true, shops:1, scanned:3, reachable:3, changedUrls:0,
  heldArchives:2, unavailableOrders:1, eligible:1, failed:0, deleted:0 });
const restored = await auditFixture({data:{order:{id:"gid://shopify/Order/99",
  displayFulfillmentStatus:"FULFILLED", fulfillments:[], closedAt:completedAt.toISOString(),
  lineItems:{nodes:[],pageInfo:{hasNextPage:false}}}}});
assert.equal(restored.failed,0);
assert.equal(restored.heldArchives,0);
assert.equal(restored.eligible,2);
for (const [reply, mode] of [[{errors:[{message:"API unavailable"}]},true],[{data:{}},true]]) {
  assert.equal((await auditFixture(reply,mode)).failed,1);
}
await assert.rejects(auditFixture(missing,false), /deletion is disabled/);
globalThis.fetch = async () => new Response(null,{status:404});
assert.equal((await auditFixture(missing,true,0)).failed,1);
globalThis.fetch = async () => new Response(archive);
const fixtureRow = {id, shop:"0k9icg-ns.myshopify.com", fileId:fileGid, url:previous,
  byteSize:archive.length, photoCount:1, hash:crypto.createHash("sha256").update(archive).digest("hex")};
let writes = 0;
const save = async args => {
  assert.deepEqual(args.data, {url:current});
  assert.deepEqual(args.where, {id,shop:fixtureRow.shop,fileId:fileGid,url:previous,hash:fixtureRow.hash,deletedAt:null});
  writes++;
  return {count:1};
};
assert.deepEqual(await locations.repairLocation(fixtureRow,current,save), {bytes:archive.length, photos:1});
for (const patch of [{photoCount:2},{hash:"wrong"},{byteSize:1},{shop:"another"}])
  await assert.rejects(locations.repairLocation({...fixtureRow,...patch},current,save));
await assert.rejects(locations.repairLocation(fixtureRow,current,async()=>({count:0})));
assert.equal(writes,1);
globalThis.fetch = realFetch;
console.log("Verified original ZIP repair, integrity, shop isolation and concurrent changes passed.");
console.log("Original URL recovery, host checks, live reachability and unconditional deletion guard passed");
assert.match(fs.readFileSync(".github/workflows/photo-original-retention.yml","utf8"), /run-original-cleanup\.mjs --dry-run'/);
console.log("Retention fixtures passed: shared holds, recovery, API errors, blocked deletes, no writes.");

const archiveShop = "0k9icg-ns.myshopify.com";
let incompleteIndex = false;
const {indexedOriginals} = load("app/lib/archive-index.server.ts",{
  "../db.server":{default:{
    originalArchiveIndex:{findUnique:async()=>({shop:archiveShop, number:"1234", orderId:"order",archiveIds:["b","a"]})},
    photoOriginalArchive:{findMany:async({where})=>{
      assert.equal(where.shop,archiveShop);
      assert.equal(where.deletedAt,null);
      assert.equal(where.orders.some.orderId,"order");
      return incompleteIndex ? [{id:"a"}] : [{id:"a"},{id:"b"}];
    }}
  }}
});
assert.deepEqual((await indexedOriginals(archiveShop,"1234")).map(r=>r.id),["b","a"]);
assert.deepEqual(await indexedOriginals("other","1234"),[]);
assert.deepEqual(await indexedOriginals(archiveShop,"1235"),[]);
incompleteIndex = true;
await assert.rejects(indexedOriginals(archiveShop,"1234"),/incomplete/);
console.log("Historical original archive isolation, order, and missing-link checks passed.");

const saved = load("app/lib/saved-print.server.ts",{
  "../db.server":{default:{}},
  "./polaroid-print-layout":load("app/lib/polaroid-print-layout.ts")
});
assert.equal(saved.assetAllowed("https://cdn.shopify.com/s/files/1/0803/7931/4361/uploads/print.zip"),true);
assert.equal(saved.assetAllowed("https://example.com/print.zip"),false);
assert.deepEqual(await saved.savedLines("other","1029"),[]);
assert.deepEqual(saved.selectAssets({customAttributes:[{key:"_Personalised Preview",value:"test"}]}).customAttributes,[]);
console.log("Saved print file host, shop and preview exclusion checks passed");
