import {zipSync} from "fflate";
import {PDFDocument} from "pdf-lib";
export async function savedArtwork(count:number,width:number,height:number,kind:"originals"|"pdf"|"zip",fetchPart:(part:number)=>Promise<Response>){
  const files:Record<string,Uint8Array>={};
  const doc=await PDFDocument.create();
  if(!count)throw Error("No source files saved.");
  for(let i=1;i<=count;i++){
    const response=await fetchPart(i);
    if(!response.ok)throw Error("Saved source "+i+" unavailable. No partial download.");
    const b=new Uint8Array(await response.arrayBuffer());
    const ext=b[0]===255&&b[1]===216?"jpg":b[0]===137&&b[1]===80?"png":
      String.fromCharCode(...b.slice(8,12))==="WEBP"?"webp":"";
    if(!ext)throw Error("Invalid source image.");
    if(kind!=="pdf")files[(kind==="originals"?"originals/":"artwork/")+String(i).padStart(3,"0")+"."+ext]=b;
    if(kind==="originals")continue;
    if(ext==="webp")throw Error("Print source requires conversion.");
    const image=await (ext==="jpg"?doc.embedJpg(b):doc.embedPng(b));
    const w=width||image.width/300,h=height||image.height/300;
    if(!Number.isFinite(w+h)||w<=0||h<=0||Math.abs((image.width/image.height)/(w/h)-1)>.03)throw Error("Check artwork dimensions.");
    const rotate=w>h;
    if(Math.max(w,h)>19||Math.min(w,h)>13)throw Error("Artwork exceeds the sheet size.");
    const page=doc.addPage([936,1368]);
    const {degrees}=await import("pdf-lib");
    page.drawImage(image,{width:w*72,height:h*72,x:rotate?468+h*36:468-w*36,y:684-(rotate?w:h)*36,rotate:degrees(rotate?90:0)});
  }
  if(kind!=="originals"){
    const pdf=await doc.save();
    if(kind==="pdf")return pdf;
    files["sheets/13x19-300dpi.pdf"]=pdf;
  }
  return zipSync(files,{level:0});
}