// Run with node and the absolute path to the unpacked PGlite dist/index.cjs.
const { PGlite } = require(process.argv[2]);
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
(async () => {
 const db = new PGlite();
 try {
 await db.exec(`create role anon; create role authenticated; create role service_role;
 create table public.cartwala_spiral_sessions(id uuid primary key,token_hash text,requester_hash text,created_at timestamptz,spec jsonb,file_sizes jsonb,sealed_at timestamptz);
 alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
 alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;`);
 await db.exec(fs.readFileSync(path.join(__dirname,'../migrations/20261209_spiral_order_line_binding.sql'),'utf8'));
 const book='00000000-0000-4000-8000-000000000001', other=book.slice(0,-1)+'2', owner='a'.repeat(64), manifest='b'.repeat(64), cart='c'.repeat(64);
 const variant='gid://shopify/ProductVariant/1', shop='0k9icg-ns.myshopify.com',product='gid://shopify/Product/15688706523321',order='gid://shopify/Order/1',line='gid://shopify/LineItem/2';
 for(const id of [book,other]) await db.query('insert into public.cartwala_spiral_sessions(id,token_hash,created_at,sealed_at) values ($1,$2,now(),now())',[id,owner]);
 const finalize=[book,owner,manifest,cart,variant];
 const redeem=[book,manifest,cart,shop,product,variant,order,line,new Date().toISOString()];
 async function rpc(name,args){return (await db.query('select public.cartwala_spiral_'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') as ok',args)).rows[0].ok}
 const check=async(label,name,args,expected)=>{assert.equal(await rpc(name,args),expected);console.log('PASS '+label)};
 const replace=(args,i,v)=>args.map((x,j)=>i===j?v:x);
 for(const role of ['anon','authenticated','service_role']){
 await db.exec('set role '+role);
 await assert.rejects(db.query('select book_id from public.cartwala_spiral_order_bindings'),e=>e.code==='42501');
 if(role!=='service_role') for(const [name,args] of [['finalize',finalize],['redeem',redeem]]) await assert.rejects(rpc(name,args),e=>e.code==='42501');
 console.log('PASS '+role+' direct table access denied'+(role==='service_role'?'':', both RPCs denied'));await db.exec('reset role')}
 await db.exec('set role service_role');
 await check('unbound denied','redeem',redeem,false);
 await check('wrong creator denied','finalize',replace(finalize,1,'d'.repeat(64)),false);
 await check('invalid digest denied','finalize',replace(finalize,2,'invalid'),false);
 await check('creator finalization','finalize',finalize,true);
 await check('identical finalize retry','finalize',finalize,true);
 await check('cart replacement denied','finalize',replace(finalize,3,'e'.repeat(64)),false);
 redeem[8]=(await db.query('select clock_timestamp() as t')).rows[0].t.toISOString();
 for(const [i,v,label] of [[1,cart,'manifest'],[2,manifest,'cart'],[3,'elsewhere.myshopify.com','shop'],[4,'gid://shopify/Product/1','product'],[5,variant+'0','variant'],[7,'invalid','line identifier']])await check('wrong '+label+' denied','redeem',replace(redeem,i,v),false);
 await check('first same-order redemption','redeem',redeem,true);
 await check('same-line retry','redeem',redeem,true);
 await check('different order denied','redeem',replace(redeem,6,order+'0'),false);
 await check('different line denied','redeem',replace(redeem,7,line+'0'),false);
 await check('second finalized book','finalize',replace(finalize,0,other),true);
 let second=replace(redeem,0,other);second[8]=(await db.query('select clock_timestamp() as t')).rows[0].t.toISOString();
 await check('line already bound to other book denied','redeem',second,false);
 await db.exec("reset role; update public.cartwala_spiral_sessions set created_at=now()-interval '32 days', sealed_at=now()-interval '31 days' where id='00000000-0000-4000-8000-000000000002'; update public.cartwala_spiral_order_bindings set finalized_at=now()-interval '31 days' where bound_line is null; set role service_role");
 await check('expired creator cannot finalize again','finalize',replace(finalize,0,other),false);
 second[7]+='0';
 const timestamp=async interval=>(await db.query('select now() + $1::interval as t',[interval])).rows[0].t.toISOString();
 second[8]=await timestamp('-32 days');
 await check('order predating finalization denied','redeem',second,false);
 second[8]=await timestamp('1 day');
 await check('future order denied','redeem',second,false);
 second[8]=await timestamp('-25 days');
 await check('checkout six days after finalization accepted at first staff lookup 25 days after order','redeem',second,true);
 await check('same order and line re-download 25 days after checkout','redeem',second,true);
 await check('re-download from another line denied','redeem',replace(second,7,line+'9'),false);
 } finally {await db.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
