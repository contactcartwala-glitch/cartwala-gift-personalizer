import {staffExport} from "./handler.ts";
import {Buffer} from "node:buffer";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";

Deno.test("private export proof, sealed manifest and three scoped responses", async () => {
  const {privateKey,publicKey}=generateKeyPairSync("ed25519");
  Deno.env.set("CARTWALA_SPIRAL_EXPORT_PUBLIC_KEY",Buffer.from(publicKey.export({format:"jwk"}).x!,"base64url").toString("hex"));
  const book:string=crypto.randomUUID(), stamp=new Date().toISOString();
  const proof={cartDigest:"a".repeat(64),product:"gid://shopify/Product/15688706523321",variant:"gid://shopify/ProductVariant/1",orderedAt:stamp,shop:"0k9icg-ns.myshopify.com",book,order:"gid://shopify/Order/1",line:"gid://shopify/LineItem/2",
    format:"pdf",aud:"cartwala-spiral-export-v1",exp:Math.floor(Date.now()/1000)+25};
  const send=(p=proof,key=privateKey)=>{const body=JSON.stringify(p);return staffExport(new Request("https://example.invalid/staff-export",
    {method:"POST",body,headers:{"x-spiral-signature":sign(null,Buffer.from(body),key).toString("hex")}}))};
  const saved=globalThis.fetch;
  const files=["000-front-cover.jpg",...Array.from({length:10},(_,i)=>String(i+1).padStart(3,"0")+"-page.jpg"),
    "011-back-cover.jpg","print.pdf","original-000.png","original-001.jpg"];
  const pdf="%PDF-1.4\n/MediaBox [0 0 936 1368]"; let binding=true; let legacy=false; let sealed=true, tamper=false, reads=0;
  globalThis.fetch=async input=>{
    reads++;
    const uri=String(input);
    if(uri.endsWith("/rpc/cartwala_spiral_redeem")) return Response.json(binding);
    if(uri.includes("/rest/v1/")) return Response.json([{id:book,sealed_at:sealed?stamp:null,
      spec:{size:"4\u00d76",orientation:"Portrait",pages:10,originalTypes:["image/png","image/jpeg"]}}]);
    if(uri.endsWith("/book.json")) return Response.json({id:book,sealedAt:stamp,originalNames:["photo.png","photo.png"],files:tamper?["../other.pdf"]:files});
    assert(files.some(name=>uri.endsWith("/"+book+"/"+name)));
    return new Response(uri.endsWith("/print.pdf") ? (legacy?"%PDF-1.4 /MediaBox [0 0 288 432]":pdf) : "fixture");
  };
  const flag = "CARTWALA_SPIRAL_EXPORT_ENABLED";
  const previousFlag = Deno.env.get(flag);
  try {
    for (const value of [undefined, "0", "true"]) {
      if (value === undefined) Deno.env.delete(flag);
      else Deno.env.set(flag, value);
      assert.equal((await send()).status, 404);
      assert.equal(reads, 0);
    }
    Deno.env.set(flag, "1");
    assert.equal((await send(proof,generateKeyPairSync("ed25519").privateKey)).status,403);
    assert.equal((await send({...proof,shop:"another.myshopify.com"})).status,403);
    assert.equal((await send({...proof,exp:0})).status,403);
    assert.equal((await send({...proof,book:"../outside"})).status,403);
    assert.equal(reads,0);
    sealed=false; assert.equal((await send()).status,404); sealed=true;
    tamper=true; assert.equal((await send()).status,409); tamper=false;
    binding=false;assert.equal((await send()).status,409);binding=true;
    files.push(files[0]); assert.equal((await send()).status,409); files.pop();
    legacy=true; assert.equal((await send()).status,409); assert.equal((await send({...proof,format:"print"})).status,409); legacy=false; assert.equal(await (await send()).text(),pdf);
    for(const format of ["print","originals"]){
      const response=await send({...proof,format});assert.equal(response.status,200);
      const bytes=new Uint8Array(await response.arrayBuffer());
      const view=new DataView(bytes.buffer);
      const entries:string[]=[];
      for(let i=0;i+46<=bytes.length;i++){
        if(view.getUint32(i,true)!==0x02014b50) continue;
        const length=view.getUint16(i+28,true);
        entries.push(new TextDecoder().decode(bytes.subarray(i+46,i+46+length)));
      }
      assert.deepEqual(entries,format==="originals"?["book-01/001-photo.png","book-01/002-photo.png"]:["READ-ME.txt","book-01/book.json","book-01/13x19-duplex.pdf"]);
    }
  } finally {
    if (previousFlag === undefined) Deno.env.delete(flag);
    else Deno.env.set(flag, previousFlag);
    globalThis.fetch=saved; Deno.env.delete("CARTWALA_SPIRAL_EXPORT_PUBLIC_KEY");
  }
});
