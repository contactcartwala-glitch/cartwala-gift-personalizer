import { spiralExportsEnabled } from "../lib/spiral-export-enabled.server";
import { createHash } from "node:crypto";
import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";

import { signSpiralBody, spiralShop as shop } from "../lib/spiral-signature.server";
type SpiralOrderResult = {errors?: unknown[]; data?: {shop?: {myshopifyDomain?:string}; order?: {id:string;createdAt:string;cartToken:string|null;cancelledAt:string|null;lineItems:{pageInfo:{hasNextPage:boolean};nodes:Array<{id:string;currentQuantity:number;product?:{id:string}|null;variant?:{id:string}|null;customAttributes:Array<{key:string;value:string}>}>}}|null}};
const product = "gid://shopify/Product/15688706523321";
const endpoint = "https://dcxltdwmbgvrqyegomwm.supabase.co/functions/v1/cartwala-spiral/staff-export";

export async function action({request}:ActionFunctionArgs) {
  if (!spiralExportsEnabled()) return new Response(null, {status:404, headers:{"Cache-Control":"no-store"}});
  const {admin,session} = await authenticate.admin(request);
  const fail = (status:number) => new Response(null,{status,headers:{"Cache-Control":"no-store"}});
  if (session.shop !== shop || request.method !== "POST") return fail(404);
  const input = await request.formData();
  const [order,line,format] = ["order","line","format"].map(k=>String(input.get(k)||""));
  if (!/^gid:\/\/shopify\/Order\/\d+$/.test(order) || !/^gid:\/\/shopify\/LineItem\/\d+$/.test(line) ||
      !["pdf","print","originals"].includes(format)) return fail(400);
  // Print Files lists the first 100 lines. Require membership in that same order here.
  const result = await (await admin.graphql(`query SpiralExportOrder($id:ID!) {
    shop { myshopifyDomain }
    order(id:$id){id createdAt cartToken cancelledAt lineItems(first:100){pageInfo{hasNextPage} nodes{id currentQuantity variant{id} product{id} customAttributes{key value}}}}
  }`, {variables:{id:order}})).json() as SpiralOrderResult;
  const record=result.data?.order;
  if (result.errors || result.data?.shop?.myshopifyDomain!==shop || record?.id!==order || record.cancelledAt) return fail(404);
  const item=record.lineItems.nodes.find((x:{id:string})=>x.id===line);
  const markers=item?.customAttributes.filter((a:{key:string})=>a.key==="_SpiralBook");
  if (item?.product?.id!==product || item.currentQuantity<1 || markers?.length!==1 ||
      !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(markers[0].value)) return fail(404);
  if (record.lineItems.pageInfo?.hasNextPage !== false || typeof record.cartToken !== "string" ||
      !record.cartToken || !Number.isFinite(Date.parse(record.createdAt)) || !item.variant?.id) return fail(409);
  const book = markers[0].value;
  const matches = record.lineItems.nodes.filter((entry: {customAttributes: {key:string;value:string}[]}) =>
    entry.customAttributes.some(attr => attr.key === "_SpiralBook" && attr.value === book));
  if (matches.length !== 1) return fail(409);
  const cartDigest = createHash("sha256").update(record.cartToken,"utf8").digest("hex");
  const body=JSON.stringify({aud:"cartwala-spiral-export-v1",exp:Math.floor(Date.now()/1000)+30,
    shop,order,line,book,format,cartDigest,product,variant:item.variant.id,orderedAt:record.createdAt});
  const signature = signSpiralBody(body);
  if (!signature) return fail(503);
  const response=await fetch(endpoint,{method:"POST",redirect:"error",headers:{"Content-Type":"application/json",
    "x-spiral-signature":signature},body});
  const mime=format==="pdf"?"application/pdf":"application/zip";
  if (!response.ok || response.headers.get("content-type")!==mime) return fail(502);
  return new Response(response.body,{headers:{"Content-Type":mime,"Cache-Control":"private, no-store",
    "X-Content-Type-Options":"nosniff","Content-Disposition":'attachment; filename="spiral-'+format+(format==="pdf"?'.pdf"':'.zip"')}});
}
