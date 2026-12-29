import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { savedLines, assetAllowed } from "../lib/saved-print.server";
export const loader = async ({request}:LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const deny=()=>new Response(null,{status:404,headers:{"Cache-Control":"no-store"}});
  const q=new URL(request.url).searchParams;
  const kind=q.get("kind"),part=q.get("part")||"";
  if(!/^[1-9]\d{0,3}$/.test(part) || (kind!=="parts"&&kind!=="originals"&&kind!=="artwork"))return deny();
  const scopes=await admin.graphql("query SavedAccess { currentAppInstallation { accessScopes { handle } } }");
  const access=await scopes.json() as {data?:{currentAppInstallation?:{accessScopes?:Array<{handle:string}>}}};
  if(!access.data?.currentAppInstallation?.accessScopes?.some(s=>["read_orders","write_orders"].includes(s.handle)))return deny();
  const rows=await savedLines(session.shop,q.get("number")||"");
  const url=rows.find(r=>r.line===q.get("line"))?.[kind][Number(part)-1];
  if(!url||!assetAllowed(url))return deny();
  try {
    const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(45000)});
    if(!response.ok||!response.body||Number(response.headers.get("content-length"))>20971520)return deny();
    const reader=response.body.getReader(),chunks:Uint8Array[]=[];
    let size=0;
    for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;
      if(size>20971520){await reader.cancel();return deny();}chunks.push(value);}
    const bytes=new Uint8Array(size);let offset=0;
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    if(kind==="parts" && (bytes[0]!==80||bytes[1]!==75||bytes[2]!==3||bytes[3]!==4)) return deny();
    return new Response(bytes,{headers:{"Content-Type":"application/octet-stream","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
  }catch{return deny();}
};