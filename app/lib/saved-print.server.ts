import prisma from "../db.server";
import { CARTWALA_SHOP, isCartwalaPhotoPrint, polaroidZipUrls } from "./polaroid-print-layout";
type Pair = {key:string;value:string};
export type SavedLine = { id:string; title:string; currentQuantity:number; product:{id:string}|null; customAttributes:Pair[] };
export function selectAssets(line:SavedLine) {
  const keys = /^(_Cartwala Design JSON|_tib_design_link_\d+|_Album print \d+-.*|Album print pages|Album size|_Cartwala Signature Day Design|Print files \d+|Number of prints|Print size|Border|Print style|_Cartwala Original archive \d+|Uploaded Photo|_?Upload your photo|_Cartwala Original photo-frame-main|_Cartwala Source photo-1|Original photo|_?\d+|_1 MASK|_Upload Photo \d+|_Cartwala Print (Width|Height))$/i;
  return {id:line.id,title:line.title,currentQuantity:line.currentQuantity,product:line.product,
    customAttributes:line.customAttributes.filter(a=>keys.test(a.key))};
}
export function assetAllowed(s:string) {
  return /^https:\/\/cdn\.shopify\.com\/s\/files\/1\/0803\/7931\/4361\/(?:files|uploads)\/[^#\\\s]+$/i.test(s) ||
    /^https:\/\/cdn\.teeinblue\.com\/[^#\\\s]+\.png(?:\?[^#\s]*)?$/i.test(s);
}
export async function savedLines(shop:string, number:string) {
  if(shop!==CARTWALA_SHOP || !/^\d{1,15}$/.test(number))return [];
  const order=await prisma.savedPrintOrder.findUnique({where:{shop_number:{shop,number}}});
  if(!order || !Array.isArray(order.lines))return [];
  const seen = new Set<string>();
  const rows=[];
  for(const line of order.lines as unknown as SavedLine[]) {
    if(!(line.currentQuantity>0))continue;
    const attrs=Object.fromEntries(line.customAttributes.map(a=>[a.key,a.value]));
    let originals:string[]=[], artwork:string[]=[], parts:string[]=[];
    let width=0,height=0;
    const sig=attrs["_Cartwala Signature Day Design"];
    if(sig){
      if(seen.has(sig)) continue;
      seen.add(sig);
      const design=await prisma.signatureDayDesign.findFirst({where:{shop,id:sig}});
      if(design){
        originals=design.sourceUrls as string[];
        artwork=(design.printUrls as Array<{front:string;back?:string}>).flatMap(p=>[p.front,p.back||""]).filter(Boolean);
        width=210/25.4;height=297/25.4;
      }
    } else if(isCartwalaPhotoPrint(attrs,line.product?.id)){
      parts=polaroidZipUrls(attrs).map(p=>p.url);
    } else {
      const pages=line.customAttributes.filter(a=>/^_Album print \d+-/.test(a.key)).sort((a,b)=>a.key.localeCompare(b.key));
      if(pages.length===Number(attrs["Album print pages"]) && pages.length && pages.every((a,i)=>Number(a.key.split(" ")[2].split("-")[0])===i)){
        const size=attrs["Album size"]?.match(/([\d.]+)\s*×\s*([\d.]+)\s*inch/i);
        if(size){width=Number(size[1]);height=Number(size[2]);artwork=pages.map(a=>a.value);}
      } else if(attrs["_tib_design_link_1"]) artwork=[attrs["_tib_design_link_1"]];
      const source=attrs["_Cartwala Original photo-frame-main"] || attrs["_Cartwala Source photo-1"] || attrs["Original photo"];
      originals=source?[source]:line.customAttributes.filter(a=>/^(Uploaded Photo|_?Upload your photo|_?\d+|_1 MASK|_Upload Photo \d+)$/i.test(a.key)).map(a=>a.value);
    }
    if(!artwork.every(assetAllowed))artwork=[];
    if(!originals.every(assetAllowed))originals=[];
    let layered=false;
    if(attrs["_Cartwala Design JSON"] && originals.length){
      try{
        const layout=JSON.parse(attrs["_Cartwala Design JSON"]);
        layered=layout?.v===1 && Array.isArray(layout.p) && layout.p.length>0 && Array.isArray(layout.t) &&
          layout.p.every((p:{l:string;i:string})=>[attrs["_Cartwala Source "+p.i],attrs["_"+p.l],attrs[p.l]].some(s=>s&&assetAllowed(s)));
      }catch{layered=false;}
    }
    rows.push({layered,title:line.title,line:line.id,qty:line.currentQuantity,originals,artwork,width,height,parts,
      attrs:layered?attrs:parts.length?Object.fromEntries(Object.entries(attrs).filter(([k])=>/^(Print files \d+|Print style|Print size|Number of prints|Border)$/.test(k))):{}});
  }
  return rows;
}
