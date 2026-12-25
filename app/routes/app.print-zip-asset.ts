import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { CARTWALA_SHOP, isCartwalaPhotoPrint, polaroidZipUrls } from "../lib/polaroid-print-layout";

type OrderResult = {errors?: unknown[]; data?: {shop?: {myshopifyDomain?:string}; order?: {id:string;cancelledAt:string|null;lineItems:{pageInfo:{hasNextPage:boolean};nodes:Array<{id:string;currentQuantity:number;product?:{id:string}|null;customAttributes:Array<{key:string;value:string}>}>}}|null}};
const reject = (status:number) => new Response(null,{status,headers:{"Cache-Control":"no-store"}});
export const loader = async ({request}:LoaderFunctionArgs) => {
  const {admin,session} = await authenticate.admin(request);
  if (session.shop !== CARTWALA_SHOP || request.method !== "GET") return reject(404);
  const input = new URL(request.url).searchParams;
  const orderId = input.get("orderId") || "", lineId = input.get("lineItemId") || "", part = input.get("part") || "";
  if (!/^gid:\/\/shopify\/Order\/[1-9]\d*$/.test(orderId) ||
      !/^gid:\/\/shopify\/LineItem\/[1-9]\d*$/.test(lineId) || !/^[1-9]\d?$/.test(part)) return reject(400);
  const result = await (await admin.graphql(`query ExactPrintZIP($id:ID!) {
    shop {myshopifyDomain}
    order(id:$id){id cancelledAt lineItems(first:100){pageInfo{hasNextPage} nodes{id currentQuantity product{id} customAttributes{key value}}}}
  }`,{variables:{id:orderId}})).json() as OrderResult;
  const order = result.data?.order;
  if (result.errors || result.data?.shop?.myshopifyDomain !== CARTWALA_SHOP ||
      order?.id !== orderId || order.cancelledAt || order.lineItems?.pageInfo?.hasNextPage !== false) return reject(404);
  const line = order.lineItems.nodes.find((entry:{id:string})=>entry.id === lineId);
  if (!line || !Number.isInteger(line.currentQuantity) || line.currentQuantity < 1 || !Array.isArray(line.customAttributes)) return reject(404);
  const entries = line.customAttributes as Array<{key:string;value:string}>;
  const keys = entries.map(a=>a.key.toLowerCase());
  if (new Set(keys).size !== keys.length) return reject(409);
  const attrs = Object.fromEntries(entries.map(a=>[a.key,a.value]));
  if (!isCartwalaPhotoPrint(attrs,line.product?.id)) return reject(404);
  let source: string | undefined;
  try {source=polaroidZipUrls(attrs).find(a=>a.index===Number(part))?.url;} catch {return reject(409);}
  if (!source) return reject(404);
  // The URL is never supplied by the caller. It came from this exact authenticated order line.
  const limit=20*1024*1024;
  try {
    const upstream=await fetch(source,{redirect:"error",headers:{Accept:"application/zip,application/octet-stream"}});
    if(!upstream.ok || !upstream.body) return reject(502);
    if(Number(upstream.headers.get("content-length")||0)>limit) return reject(413);
    const reader=upstream.body.getReader();
    const chunks:Uint8Array[] = [];let total=0;
    try{
      while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>limit){await reader.cancel();return reject(413);}chunks.push(value);}
    }finally{reader.releaseLock();}
    const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    if(bytes[0]!==0x50||bytes[1]!==0x4b||bytes[2]!==3||bytes[3]!==4) return reject(409);
    return new Response(bytes,{headers:{"Content-Type":"application/zip","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
  }catch{return reject(502);}
};
