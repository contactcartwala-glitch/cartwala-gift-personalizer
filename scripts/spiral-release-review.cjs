// Run from the review worktree with the pinned client-zip ES module as argv[2].
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const crypto = require('node:crypto');
const {pathToFileURL} = require('node:url');
(async () => {
  const zip = await import(pathToFileURL(process.argv[2]));
  const env = new Map();
  const jobs = [];
  const mocks = {};
  const globals = vm.createContext({Buffer, Response, Request, URL, URLSearchParams, Blob, Headers, ReadableStream, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, DataView, crypto:crypto.webcrypto, console, process:{env:{}},
    Deno:{env:{get:k=>env.get(k),set:(k,v)=>env.set(k,v),delete:k=>env.delete(k)},test:(_name,fn)=>jobs.push(fn)}});
  function load(file) {
    const source=fs.readFileSync(file,'utf8');
    const code=ts.transpileModule(source,{fileName:file,compilerOptions:{esModuleInterop:true,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
    const out={};
    vm.runInContext('(function(exports,require){'+code+'\n})',globals)(out,k=>k.startsWith('node:')?require(k):mocks[k]??{});
    return out;
  }
  const shop='0k9icg-ns.myshopify.com';
  const spiral={id:'line3',currentQuantity:1,product:{id:'gid://shopify/Product/15688706523321'},customAttributes:[{key:'_SpiralBook',value:crypto.randomUUID()}]};
  const rows=[{id:'album',customAttributes:[{key:'_Album print 01-page.jpg',value:'fixture'}]},{id:'mug',customAttributes:[{key:'_Cartwala Design JSON',value:'{}'}]},spiral,spiral];
  let authCalls=0;
  mocks['../shopify.server']={authenticate:{admin:async()=>{authCalls++;return {session:{shop},admin:{graphql:async q=>Response.json({data:q.includes('GrantedScopes')?{currentAppInstallation:{accessScopes:[{handle:'read_orders'}]}}:{orders:{nodes:[{id:'order',name:'fixture',lineItems:{nodes:rows}}]}}})}}}}};
  mocks['../lib/polaroid-print-layout']={CARTWALA_SHOP:shop,isCartwalaPhotoPrint:()=>false};
  mocks['../lib/spiral-export-enabled.server']=load('app/lib/spiral-export-enabled.server.ts');
  mocks['../lib/spiral-signature.server']={spiralShop:shop};
  const ui=load('app/routes/app.print-files.tsx'),api=load('app/routes/app.spiral-export.ts');
  for(const flag of [undefined,'0','true','1']){
    globals.process.env.CARTWALA_SPIRAL_EXPORT_ENABLED=flag;
    const data=await ui.loader({request:new Request('https://example.invalid')});
    assert.equal(data.loadError,null);
    assert.deepEqual(Array.from(data.items,x=>x.lineItemId),['album','mug']);
    assert.equal(data.spiralOrders.length,flag==='1'?1:0);
    const before=authCalls;
    const res=await api.action({request:new Request('https://example.invalid',{method:'POST',body:new URLSearchParams()})});
    assert.equal(res.status,flag==='1'?400:404);assert.equal(authCalls-before,flag==='1'?1:0);
  }
  console.log('PASS shared gate absent/0/true/1, API authentication boundary, unique Spiral row, album and mug loader controls');
  mocks['npm:client-zip@2.5.0']=zip;
  const edge='spiral-photo-books/supabase/functions/cartwala-spiral/';
  const handler=load(edge+'handler.ts');mocks['./handler.ts']=handler;
  const diag=()=>handler.handleRequest(new Request('https://example.invalid/cartwala-spiral/signing-check',{method:'POST'}));
  assert.equal((await diag()).status,404);
  load(edge+'export_test.ts');for(const job of jobs)await job();
  assert.equal((await diag()).status,404);
  console.log('PASS v6 default-off diagnostic and synthetic signature, binding, PDF and ZIP entry contracts');
})().catch(e=>{console.error(e);process.exitCode=1});
