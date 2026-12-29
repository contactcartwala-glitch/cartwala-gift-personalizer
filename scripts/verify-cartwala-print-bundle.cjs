const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ts=require('typescript');
const p=path.resolve(__dirname,'..');
const comp=(file,mocks={})=>{
 const result=ts.transpileModule(fs.readFileSync(path.join(p,file),'utf8'),{fileName:file,reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}});
 assert.equal(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0,file);
 const exp={};new Function('exports','require',result.outputText)(exp,n=>{if(n in mocks)return mocks[n];return require(n)});return exp;
};
let passed=0;
const check=(name,fn)=>{fn();passed++;console.log('PASS',name)};
const acheck=async(name,fn)=>{await fn();passed++;console.log('PASS',name)};
const L=comp('app/lib/polaroid-print-layout.ts');
const styleIds=[
 ['Glossy Polaroid Prints','15411775504569'],['Square Glossy Prints','15411775537337'],
 ['Vertical Glossy Prints','15411775570105'],['Horizontal Glossy Prints','15411775602873'],
 ['Large Horizontal Glossy Prints','15411775635641'],['Large Vertical Glossy Prints','15411775668409']
];
for(const [style,id] of styleIds)check('exact product '+style,()=>{assert(L.isCartwalaPhotoPrint({'Print style':style},'gid://shopify/Product/'+id));assert(!L.isCartwalaPhotoPrint({'Print style':style},'gid://shopify/Product/1'));});
for(const size of ['3 × 4 in','4 × 3 in','7 × 10 cm','5 x 5 cm','10 x 15 cm','15 x 10 cm','3 x 7 in','7 x 3 cm']){
 check(size+' exact full sheet bounds',()=>{const d=L.polaroidPrintSize(size),g=L.polaroidSheetLayout(d.width,d.height);assert(g.capacity>0);assert.equal(g.width*g.height,d.width*d.height);for(let i=0;i<g.capacity;i++){let x=L.CUT_GAP+(i%g.columns)*(g.width+L.CUT_GAP),y=L.CUT_GAP+Math.floor(i/g.columns)*(g.height+L.CUT_GAP);assert(x+g.width+L.CUT_GAP<=L.SHEET_WIDTH);assert(y+g.height+L.CUT_GAP<=L.SHEET_HEIGHT)}});
}
check('vertical and horizontal 30/50 print packs',()=>{for(const d of [[900,1200],[1200,900]]){const g=L.polaroidSheetLayout(...d);assert.equal(g.capacity,18);assert.equal(Math.ceil(30/g.capacity),2);assert.equal(Math.ceil(50/g.capacity),3);}});
const prefix='https://cdn.shopify.com/s/files/1/0803/7931/4361/uploads/';
const attrs={'Print style':'Vertical Glossy Prints','Print size':'3 × 4 in','Number of prints':'30','Print files 1':prefix+'a.zip','Print files 2':prefix+'b.zip'};
check('ZIP order',()=>assert.deepEqual(L.polaroidZipUrls(attrs).map(x=>x.index),[1,2]));
check('cross-store CDN blocked',()=>assert.throws(()=>L.polaroidZipUrls({'Print files 1':'https://cdn.shopify.com/s/files/1/9999/0000/1111/uploads/a.zip'})));
check('missing numbered ZIP blocked',()=>assert.throws(()=>L.polaroidZipUrls({'Print files 2':prefix+'b.zip'})));
check('redirect or arbitrary URL blocked',()=>assert.throws(()=>L.polaroidZipUrls({'Print files 1':'https://example.test/a.zip'})));
const O='gid://shopify/Order/9001',I='gid://shopify/LineItem/801',P='gid://shopify/Product/15411775570105';
const data=()=>({data:{shop:{myshopifyDomain:L.CARTWALA_SHOP},order:{id:O,cancelledAt:null,lineItems:{pageInfo:{hasNextPage:false},nodes:[{id:I,currentQuantity:1,product:{id:P},customAttributes:Object.entries(attrs).map(([key,value])=>({key,value}))}]}}}});
let payload=data(), shop=L.CARTWALA_SHOP, requests=0, reply=()=>new Response(new Uint8Array([80,75,3,4,1,2]),{headers:{"Content-Type":"application/zip"}});
const oldFetch=global.fetch;
global.fetch=async (url,opts)=>{requests++;assert.equal(opts.redirect,'error');assert.equal(url,attrs['Print files 2']);return reply()};
const {loader}=comp('app/routes/app.print-zip-asset.ts',{'../shopify.server':{authenticate:{admin:async()=>({session:{shop},admin:{graphql:async()=>({json:async()=>payload})}})}},'../lib/polaroid-print-layout':L});
const req=(part='2',order=O,line=I)=>new Request('https://app.test/app/print-zip-asset?'+new URLSearchParams({orderId:order,lineItemId:line,part}));
async function run(){
 await acheck('same order exact line downloads selected ZIP',async()=>{let z=await loader({request:req()});assert.equal(z.status,200);assert.equal(requests,1);assert.equal(z.headers.get('cache-control'),'private, no-store')});
 for(const [name,mutate,expected] of [
 ['other shop',()=>shop='other.myshopify.com',404],
 ['cancelled',()=>payload.data.order.cancelledAt='2026-01-01',404],
 ['different line',()=>payload.data.order.lineItems.nodes[0].id='gid://shopify/LineItem/802',404],
 ['different product',()=>payload.data.order.lineItems.nodes[0].product.id='gid://shopify/Product/2',404],
 ['zero line quantity',()=>payload.data.order.lineItems.nodes[0].currentQuantity=0,404],
 ['duplicate attribute',()=>payload.data.order.lineItems.nodes[0].customAttributes.push({key:'Print files 2',value:prefix+'other.zip'}),409],
 ['unread next page',()=>payload.data.order.lineItems.pageInfo.hasNextPage=true,404],
 ['malformed upstream payload',()=>reply=()=>new Response('not ZIP'),409],
 ['oversized upstream',()=>reply=()=>new Response('x',{headers:{'content-length':String(21*1024*1024)}}),413]
 ]){payload=data();shop=L.CARTWALA_SHOP;reply=()=>new Response(new Uint8Array([80,75,3,4]));mutate();await acheck(name,async()=>assert.equal((await loader({request:req()})).status,expected));}
 payload=data();shop=L.CARTWALA_SHOP;
 await acheck('invalid part',async()=>assert.equal((await loader({request:req('0')})).status,400));
 await acheck('unlisted part',async()=>assert.equal((await loader({request:req('3')})).status,404));
 global.fetch=oldFetch;
 const F='app/routes/app.print-files.tsx';for(const file of [F,'app/lib/polaroid-print-export.client.ts','app/routes/app.spiral-export.ts','app/lib/spiral-signature.server.ts','app/lib/spiral-export-enabled.server.ts']){
  const r=ts.transpileModule(fs.readFileSync(path.join(p,file),'utf8'),{fileName:file,reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}});
  check('syntax '+file,()=>assert.equal(r.diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error).length,0));
 }
 const s=fs.readFileSync(path.join(p,F),'utf8');check('same existing checkout unaffected, exact staff paths',()=>{assert(s.includes('isSheetPrint ? <>'));assert(s.includes('/app/spiral-export'));assert(s.includes('/app/print-zip-asset?'));assert(s.includes('Download Photos + 13 × 19 Sheets (ZIP)'));assert(s.includes('Download Originals ZIP'));});
 // Exercise the staff route with synthetic order data only.
 const book='11111111-1111-4111-8111-111111111111';
 const row={id:I,currentQuantity:1,product:{id:'gid://shopify/Product/15688706523321'},
   variant:{id:'gid://shopify/ProductVariant/123'},customAttributes:[{key:'_SpiralBook',value:book}]};
 const record={id:O,createdAt:'2026-01-01T00:00:00Z',cartToken:'test-cart',cancelledAt:null,
   lineItems:{pageInfo:{hasNextPage:false},nodes:[row]}};
 const {action}=comp('app/routes/app.spiral-export.ts',{
   '../lib/spiral-export-enabled.server':{spiralExportsEnabled:()=>true},
   '../lib/spiral-signature.server':{spiralShop:L.CARTWALA_SHOP,signSpiralBody:()=>'test-only'},
   '../shopify.server':{authenticate:{admin:async()=>({session:{shop:L.CARTWALA_SHOP},
     admin:{graphql:async()=>({json:async()=>({data:{shop:{myshopifyDomain:L.CARTWALA_SHOP},order:record}})})}})}}
 });
 const requestExport=format=>action({request:new Request('https://app.test/app/spiral-export',{
   method:'POST',body:new URLSearchParams({order:O,line:I,format})})});
 try {
   for(const format of ['print','originals','pdf']) await acheck('Spiral staff download '+format,async()=>{
     const type=format==='pdf'?'application/pdf':'application/zip';
     global.fetch=async(url,opts)=>{
       const body=JSON.parse(opts.body);
       assert.deepEqual([body.order,body.line,body.book,body.format],[O,I,book,format]);
       return new Response('fixture',{headers:{'content-type':type}});
     };
     const res=await requestExport(format);
     assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),type);
     assert.match(res.headers.get('content-disposition'),/attachment/);
     assert.equal(await res.text(),'fixture');
   });
   global.fetch=async()=>new Response('error',{headers:{'content-type':'text/html'}});
   await acheck('Spiral rejects non-PDF responses',async()=>assert.equal((await requestExport('pdf')).status,502));
   row.currentQuantity=0;
   await acheck('Spiral rejects removed lines',async()=>assert.equal((await requestExport('print')).status,404));
 } finally {global.fetch=oldFetch}
 const {PDFDocument}=require('pdf-lib');
 const {zipSync}=require('fflate');
 // Execute the same browser-side download checks used on Print Files.
 const start=s.indexOf('const sendChecked ='),end=s.indexOf('const [working,',start);
 assert(start>=0 && end>start);
 const js=ts.transpileModule(s.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 let downloads=0,receipt='';
 const verify=new Function('require','downloadBlob','setReceipt','searchParams',js+'\nreturn sendChecked;')(
   require,()=>{downloads++},r=>{receipt=r.text},new URLSearchParams());
 const doc=await PDFDocument.create();doc.addPage([936,1368]);doc.addPage([936,1368]);
 const pdf=await doc.save();
 const zip=entries=>new Blob([zipSync(entries)]);
 for(const kind of ['spiral','glossy']) await acheck(kind+' print ZIP has a checked 13x19 PDF',async()=>{
   const target=kind==='spiral'?'book-01/13x19-duplex.pdf':'sheets/13x19-300dpi.pdf';
   await verify(zip({[target]:pdf}),'sample.zip',kind);
   assert.match(receipt,/2 PDF pages at 13 × 19/);
   await assert.rejects(verify(zip({'wrong.txt':new Uint8Array([1])}),'missing.zip',kind));
 });
 await acheck('original images and standalone PDF',async()=>{
   await verify(zip({'photo.jpg':new Uint8Array([1])}),'photos.zip','originals');
   assert.match(receipt,/1 images/);await verify(new Blob([pdf]),'print.pdf','pdf');
   assert.equal(downloads,4);
 });
 await acheck('reject an incorrect final page before download',async()=>{
   doc.addPage([612,792]);
   await assert.rejects(verify(new Blob([await doc.save()]),'wrong.pdf','pdf'));
   assert.equal(downloads,4);
 });
 check('all staff export actions remain available',()=>{
   for(const label of ['Download 13 × 19 PDF','Original Photos ZIP','Print ZIP','13 × 19 PDF','Download Originals ZIP'])assert(s.includes(label),label);
   assert(s.includes('spiralOrders.map') && s.includes('downloadPolaroid(item,true)'));
 });
 console.log('TOTAL',passed,'checks passed; local synthetic only; not deployed');
}
run().catch(e=>{console.error(e);process.exitCode=1});
