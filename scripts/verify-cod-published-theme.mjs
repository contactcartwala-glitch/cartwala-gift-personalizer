import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['app/lib/cod-published-theme.server.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {parsePublishedTheme,readCodPublishedTheme}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
const id='189903372473';
const good=`Shopify.theme = {"id":${id},"role":"main"};`;
assert.equal(parsePublishedTheme(good),id);
assert.equal(parsePublishedTheme('Shopify.theme = {\n"id":189903372473,\n"role":"main"\n};'),id);
for(const bad of ['',good+good,good.replace('"main"','"unpublished"'),good.replace(id,'0'),good.replace(id,'"'+id+'"'),good.replace(id,'9007199254740992'),'Shopify.theme = {bad};'])assert.equal(parsePublishedTheme(bad),null);
const originalFetch=globalThis.fetch;
try{
 globalThis.fetch=async()=>new Response('<head>'+good+'</HEAD>'+'x'.repeat(400000),{headers:{'Content-Type':'text/html'}});
 assert.equal(await readCodPublishedTheme(true),id);
 globalThis.fetch=async()=>new Response('<head>'+good.replace('"main"','"unpublished"')+'</head>',{headers:{'Content-Type':'text/html'}});
 assert.equal(await readCodPublishedTheme(true),null);
 globalThis.fetch=async()=>new Response('unavailable',{status:503});
 assert.equal(await readCodPublishedTheme(true),null);
}finally{globalThis.fetch=originalFetch;}
console.log('Published-theme detection: multiline, bounded large response, uppercase head, invalid/duplicate/preview rejection, and unavailable response checks passed.');
