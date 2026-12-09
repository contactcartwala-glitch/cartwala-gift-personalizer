import { downloadZip } from "npm:client-zip@2.5.0";
const bucket = "cartwala-spiral-private";
const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const origins = new Set(["https://cartwala.in", "https://www.cartwala.in", "https://0k9icg-ns.myshopify.com"]);
const types: Record<string,string> = {"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/heic":"heic"};
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/;
const storage = "/storage/v1/object/";
const table = "/rest/v1/cartwala_spiral_sessions";
const maxPhoto = 20 * 1024 ** 2;
const maxPDF = 48 * 1024 ** 2;

type Book = {size:string; orientation:string; pages:number; originalTypes:string[]};
type Session = {id:string; spec:Book; created_at:string; sealed_at:string|null};
type StoredFile = {name:string; metadata?:{size?:number}};

class RequestError extends Error {
  readonly status:number;
  constructor(status:number, message:string) {super(message); this.status = status;}
}

function internal(path:string, options:RequestInit = {}) {
  const headers = new Headers(options.headers);
  headers.set("apikey", serviceKey);
  headers.set("Authorization", "Bearer " + serviceKey);
  return fetch(url + path, {...options, headers});
}

async function jsonInternal<T>(path:string, method:string, body:unknown):Promise<T> {
  const response = await internal(path, {method, headers:{"Content-Type":"application/json"},
    body:JSON.stringify(body)});
  if (!response.ok) {
    console.error("Spiral storage request failed", path.split("?")[0], response.status);
    throw new RequestError(503, "Private storage is currently unavailable.");
  }
  return (response.status === 204 ? null : await response.json()) as T;
}

async function hash(value:string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2,"0")).join("");
}

async function bodyBytes(request:Request, limit:number) {
  const declared = Number(request.headers.get("content-length"));
  if (declared > limit) throw new RequestError(413,"This file is too large.");
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError(400,"A request body is required.");
  const parts:BlobPart[] = [];
  let length = 0;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      throw new RequestError(413,"This file is too large.");
    }
    parts.push(new Uint8Array(value));
  }
  if (!length) throw new RequestError(400,"This file is empty.");
  return new Blob(parts);
}

async function parseBody(request:Request) {
  try { return JSON.parse(await (await bodyBytes(request, 16384)).text()); }
  catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400,"Invalid request data.");
  }
}

function isBook(value:unknown):value is Book {
  if (!value || typeof value !== "object") return false;
  const {size,orientation,pages,originalTypes} = value as Book;
  return ["4\u00d76","6\u00d79","8\u00d712"].includes(size) && ["Portrait","Landscape"].includes(orientation)
    && [10,20,30,40].includes(pages) && Array.isArray(originalTypes)
    && originalTypes.length >= 2 && originalTypes.length <= 2 * pages + 2
    && originalTypes.every((mime) => Object.hasOwn(types,mime));
}

async function list(id:string) {
  return await jsonInternal<StoredFile[]>(storage+"list/"+bucket,"POST",{prefix:id,limit:150});
}

async function expireAbandoned() {
  const threshold = encodeURIComponent(new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
  const filter = `?select=id&sealed_at=is.null&created_at=lt.${threshold}&limit=2`;
  const response = await internal(table + filter);
  if (!response.ok) return;
  for (const {id} of await response.json() as {id:string}[]) {
    const names = (await list(id)).map(({name}) => id + "/" + name);
    if (names.length) await jsonInternal(storage + bucket, "DELETE", {prefixes:names});
    await internal(table + "?id=eq." + id + "&sealed_at=is.null", {method:"DELETE"});
  }
}

async function create(request:Request) {
  const candidate = await parseBody(request);
  if (!isBook(candidate)) throw new RequestError(400,"Invalid book package.");
  const {size,orientation,pages,originalTypes} = candidate;
  const spec = {size,orientation,pages,originalTypes};
  const id = crypto.randomUUID();
  const token = crypto.randomUUID() + crypto.randomUUID();
  const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
  const accepted = await jsonInternal<boolean>("/rest/v1/rpc/cartwala_spiral_create_session","POST",{
    book_id:id, upload_hash:await hash(token), requester:await hash(serviceKey + ip), book_spec:spec
  });
  if (!accepted) throw new RequestError(429,"The upload service is busy. Please try again later.");
  return {id,token};
}

async function authorize(request:Request, id:string):Promise<Session> {
  const token = request.headers.get("Authorization")?.match(/^Bearer ([a-f\d-]{72})$/)?.[1];
  if (!token || !uuid.test(token.slice(0,36)) || !uuid.test(token.slice(36))) {
    throw new RequestError(401,"A valid upload session is required.");
  }
  const response = await internal(table + "?select=id,spec,created_at,sealed_at&id=eq."+id+"&token_hash=eq."+await hash(token));
  if (!response.ok) throw new RequestError(503,"Upload session could not be checked.");
  const [session] = await response.json() as Session[];
  if (!session || Date.now() - Date.parse(session.created_at) > 2 * 60 * 60 * 1000) {
    throw new RequestError(404,"This upload session is unavailable or expired.");
  }
  return session;
}

function expected(spec:Book) {
  const files = new Map<string,string>();
  const pad = (i:number) => String(i).padStart(3,"0");
  files.set("000-front-cover.jpg","image/jpeg");
  for (let i = 1; i <= spec.pages; i++) files.set(pad(i)+"-page.jpg","image/jpeg");
  files.set(pad(spec.pages+1)+"-back-cover.jpg","image/jpeg");
  files.set("print.pdf","application/pdf");
  spec.originalTypes.forEach((mime,i) => files.set("original-"+pad(i)+"."+types[mime],mime));
  return files;
}

async function signatureMatches(blob:Blob, type:string) {
  const b = new Uint8Array(await blob.slice(0,64).arrayBuffer());
  const text = new TextDecoder();
  switch (type) {
    case "image/jpeg": return b[0] === 255 && b[1] === 216 && b[2] === 255;
    case "image/png": return [137,80,78,71,13,10,26,10].every((byte,i)=>b[i] === byte);
    case "image/webp": return text.decode(b.slice(0,4)) === "RIFF" && text.decode(b.slice(8,12)) === "WEBP";
    case "image/heic": {
      if (text.decode(b.slice(4,8)) !== "ftyp") return false;
      for (let i = 8; i + 4 <= b.length; i += 4) {
        if (["heic","heix","hevc","hevx"].includes(text.decode(b.slice(i,i+4)))) return true;
      }
      return false;
    }
    case "application/pdf": return text.decode(b.slice(0,5)) === "%PDF-";
    default: return false;
  }
}

async function put(key:string, mime:string, body:Blob) {
  const response = await internal(storage+bucket+"/"+key, {method:"POST",
    headers:{"Content-Type":mime,"x-upsert":"false"},body});
  if (response.ok) return;
  const failure = await response.json().catch(() => ({}));
  if (response.status === 409 || failure.error === "Duplicate" || failure.code === "ResourceAlreadyExists") return;
  console.error("Spiral object write failed", response.status);
  throw new RequestError(503,"A private print file could not be saved.");
}

async function upload(request:Request, session:Session, name:string, files:StoredFile[]) {
  if (session.sealed_at || files.some(({name}) => name === "book.json")) throw new RequestError(409,"This book has already been saved.");
  const mime = expected(session.spec).get(name);
  if (!mime || request.headers.get("Content-Type") !== mime) throw new RequestError(400,"Unknown file or incorrect format.");
  if (files.some((entry) => entry.name === name)) return {stored:true};
  const blob = await bodyBytes(request, name === "print.pdf" ? maxPDF : maxPhoto);
  if (!await signatureMatches(blob,mime)) throw new RequestError(415,"The file format does not match its content.");
  const reserved = await jsonInternal<boolean>("/rest/v1/rpc/cartwala_spiral_reserve_file","POST",{
    book_id:session.id, file_name:name, file_bytes:blob.size
  });
  if (!reserved) throw new RequestError(413,"The book exceeds the total private storage allowance.");
  await put(session.id+"/"+name,mime,blob);
  return {stored:true};
}

async function seal(request:Request, session:Session, files:StoredFile[]) {
  if (files.some(({name}) => name === "book.json")) {
    if (!session.sealed_at) await jsonInternal(table + "?id=eq." + session.id,"PATCH",{sealed_at:new Date().toISOString()});
    return {id:session.id, sealed:true};
  }
  const info = await parseBody(request);
  if (!info || typeof info.design !== "string" || !/^cw-[1-8]-(?:[1-9]|10)$/.test(info.design)
    || !Array.isArray(info.originalNames) || info.originalNames.length !== session.spec.originalTypes.length
    || info.originalNames.some((name:unknown) => typeof name !== "string" || name.length < 1 || name.length > 255)) {
    throw new RequestError(400,"Invalid book manifest.");
  }
  const existing = new Set(files.map(({name}) => name));
  const required = [...expected(session.spec).keys()];
  if (required.some((name) => !existing.has(name))) throw new RequestError(409,"Some print files have not been saved.");
  const now = new Date().toISOString();
  const manifest = {id:session.id, ...session.spec, design:info.design, originalNames:info.originalNames,
    files:required, printDpi:300, sealedAt:now};
  await put(session.id+"/book.json","application/json",new Blob([JSON.stringify(manifest)]));
  await jsonInternal(table + "?id=eq." + session.id,"PATCH",{sealed_at:now});
  return {id:session.id,sealed:true};
}


async function finalizeCheckout(request:Request, session:Session) {
  if (!session.sealed_at) throw new RequestError(409,"Save the book before adding it to your cart.");
  const input = JSON.parse(await (await bodyBytes(request,1024)).text());
  if (!input || typeof input.cartDigest !== "string" || !/^[0-9a-f]{64}$/.test(input.cartDigest) ||
      typeof input.variant !== "string" || !/^gid:\/\/shopify\/ProductVariant\/[1-9]\d*$/.test(input.variant)) throw new RequestError(400,"Invalid cart confirmation.");
  const manifest = await internal(storage+bucket+"/"+session.id+"/book.json");
  if (!manifest.ok) throw new RequestError(409,"The saved book is unavailable.");
  const matched = await jsonInternal<boolean>("/rest/v1/rpc/cartwala_spiral_finalize","POST",{
    book:session.id,owner_hash:await hash(request.headers.get("Authorization")!.slice(7)),
    manifest_digest:await hash(await manifest.text()),cart_digest:input.cartDigest,variant:input.variant
  });
  if (matched !== true) throw new RequestError(409,"Your cart could not be confirmed.");
  return {finalized:true};
}

async function verifiedBody(request: Request) {
  const deny = (status: number) => new Response(null, {status, headers: {"Cache-Control":"no-store"}});
  if (request.method !== "POST" || request.headers.has("origin")) return deny(403);
  const publicKey = Deno.env.get("CARTWALA_SPIRAL_EXPORT_PUBLIC_KEY");
  if (!publicKey || !/^[a-f0-9]{64}$/.test(publicKey)) return deny(503);
  const signature = request.headers.get("x-spiral-signature") || "";
  if (!/^[a-f0-9]{128}$/.test(signature)) return deny(403);
  const body = await bodyBytes(request, 2048);
  const bytes = await body.arrayBuffer();
  const key = await crypto.subtle.importKey("raw", Uint8Array.from(publicKey.match(/../g)!, x=>parseInt(x,16)), "Ed25519",false,["verify"]);
  if (!await crypto.subtle.verify("Ed25519",key,Uint8Array.from(signature.match(/../g)!, x=>parseInt(x,16)), bytes)) return deny(403);
  return bytes;
}

async function signingCheck(request: Request) {
  const reply = (status: number) => new Response(null, {status, headers: {"Cache-Control":"no-store"}});
  if (Deno.env.get("CARTWALA_SPIRAL_SIGNING_CHECK") !== "1") return reply(404);
  const bytes = await verifiedBody(request);
  if (bytes instanceof Response) return bytes;
  const p = JSON.parse(new TextDecoder().decode(bytes));
  const now = Math.floor(Date.now()/1000);
  if (!p || Object.keys(p).sort().join(",") !== "aud,exp,nonce,shop" ||
      p.aud !== "cartwala-spiral-signing-smoke-v1" || p.shop !== "0k9icg-ns.myshopify.com" ||
      typeof p.nonce !== "string" || !/^[a-f0-9]{64}$/.test(p.nonce) ||
      !Number.isSafeInteger(p.exp) || p.exp <= now || p.exp > now+30) return reply(403);
  return reply(204);
}

export async function staffExport(request: Request) {
  const deny = (status: number) => new Response(null, {status, headers: {"Cache-Control":"no-store"}});
  if (Deno.env.get("CARTWALA_SPIRAL_EXPORT_ENABLED") !== "1") return deny(404);
  const bytes = await verifiedBody(request);
  if (bytes instanceof Response) return bytes;
  let p: {aud:string; shop:string; exp:number; book:string; order:string; line:string; format:string;cartDigest:string;product:string;variant:string;orderedAt:string};
  try { p = JSON.parse(new TextDecoder().decode(bytes)); } catch { return deny(403); }
  if (!p || typeof p !== "object" || Array.isArray(p)) return deny(403);
  const now = Math.floor(Date.now()/1000);
  if (p.aud !== "cartwala-spiral-export-v1" || p.shop !== "0k9icg-ns.myshopify.com" ||
      !Number.isSafeInteger(p.exp) || p.exp <= now || p.exp > now+30 || typeof p.book !== "string" || typeof p.order !== "string" || typeof p.line !== "string" || !uuid.test(p.book) ||
      !/^gid:\/\/shopify\/Order\/\d+$/.test(p.order) || !/^gid:\/\/shopify\/LineItem\/\d+$/.test(p.line) ||
      !["pdf","print","originals"].includes(p.format)) return deny(403);
  const row = await internal(table+"?id=eq."+p.book+"&select=id,spec,sealed_at");
  if (!row.ok) return deny(503);
  const [session] = await row.json();
  if (!session?.sealed_at || !isBook(session.spec)) return deny(404);
  const read = (name:string) => internal(storage+bucket+"/"+p.book+"/"+name);
  const stored = await read("book.json");
  if (!stored.ok) return deny(409);
  const manifestText = await stored.text();
  const m = JSON.parse(manifestText);
  const names = [...expected(session.spec).keys()];
  if (m.id !== p.book || Date.parse(m.sealedAt)!==Date.parse(session.sealed_at) ||
      !Array.isArray(m.files) || m.files.length!==names.length || !names.every(n=>m.files.includes(n))) return deny(409);
  if (typeof p.cartDigest !== "string" || !/^[0-9a-f]{64}$/.test(p.cartDigest) ||
      p.product !== "gid://shopify/Product/15688706523321" || typeof p.variant !== "string" ||
      typeof p.orderedAt !== "string" || !Number.isFinite(Date.parse(p.orderedAt))) return deny(403);
  const bound = await jsonInternal<boolean>("/rest/v1/rpc/cartwala_spiral_redeem","POST",{
    book:p.book,manifest_digest:await hash(manifestText),cart_digest:p.cartDigest,shop:p.shop,product:p.product,
    variant:p.variant,order_gid:p.order,line_gid:p.line,ordered_at:p.orderedAt
  });
  if (bound !== true) return deny(409);
  const headers = {"Content-Type":p.format==="pdf"?"application/pdf":"application/zip","Cache-Control":"private, no-store",
    "X-Content-Type-Options":"nosniff","Content-Disposition":'attachment; filename="spiral-'+p.format+(p.format==="pdf"?'.pdf"':'.zip"')};
  if (p.format!=="originals") {
    const check=await internal(storage+bucket+"/"+p.book+"/print.pdf",{headers:{Range:"bytes=0-4095"}});
    if (!check.ok || !check.body) return deny(409);
    const reader=check.body.getReader();
    let header="";
    try {
      while(header.length<4096) {
        const {value,done}=await reader.read();
        if(done) break;
        header+=new TextDecoder("latin1").decode(value.subarray(0,4096-header.length));
      }
    } finally { await reader.cancel(); }
    if (!header.startsWith("%PDF-") || !header.includes("/MediaBox [0 0 936 1368]")) return deny(409);
  }
  if (p.format==="pdf") {
    const pdf=await read("print.pdf");
    return pdf.ok ? new Response(pdf.body,{headers}) : deny(409);
  }
  if (p.format==="originals" && (!Array.isArray(m.originalNames) || m.originalNames.length!==session.spec.originalTypes.length || !m.originalNames.every((n:unknown)=>typeof n==="string"))) return deny(409);
  async function* entries() {
    if (p.format==="print") {
      yield {name:"READ-ME.txt",input:"Spiral Photo Book — 13 x 19 inch sheets\r\n\r\nPrint the PDF at Actual Size (100%), duplex, flip on long edge.\r\nUse the COVER STOCK pages for covers. Use INNER STOCK pages for the album sheets.\r\nFeed each stock group as one duplex job, beginning on its FRONT page.\r\nConfirm front/back crop registration on one test sheet before cutting production.\r\nTrim on the crop marks. Keep the printed sheet order with sheet 1 on top.\r\nAfter cutting, collect the stacks in front-side slot order (left to right, then top to bottom).\r\nKeep each slot stack in sheet order, or sort by its P number before binding.\r\nC1 is the front cover. Put the P stacks in sequence behind it, then C2 as the back cover.\r\nThe printable artwork reserves the 0.30-inch spiral gutter.\r\nBind with one clear, colourless protective sheet outside each printed cover. Do not print on them.\r\n"};
      yield {name:"book-01/book.json",input:JSON.stringify(m,null,2)};
      const pdf=await read("print.pdf");
      if (!pdf.ok || !pdf.body) throw new Error("Missing sealed print file");
      yield {name:"book-01/13x19-duplex.pdf",input:pdf.body};
      return;
    }
    const originals=names.filter(name=>name.startsWith("original-"));
    for (const [i,name] of originals.entries()) {
      const object=await read(name);
      if (!object.ok || !object.body) throw new Error("Missing sealed original");
      const safe=m.originalNames[i].replace(/[\x00-\x1f<>:"/\\|?*]/g,"_").replace(/^[. ]+|[. ]+$/g,"").slice(0,200);
      const filename=safe || "photo."+name.split(".").pop();
      yield {name:"book-01/"+String(i+1).padStart(3,"0")+"-"+filename,input:object.body};
    }
  }
  return new Response(downloadZip(entries()).body,{headers});
}

export async function handleRequest(request:Request) {
  if (new URL(request.url).pathname.endsWith("/cartwala-spiral/signing-check")) {
    try { return await signingCheck(request); } catch { return new Response(null,{status:403,headers:{"Cache-Control":"no-store"}}); }
  }
  if (new URL(request.url).pathname.endsWith("/cartwala-spiral/staff-export")) {
    try { return await staffExport(request); } catch { return new Response(null,{status:409,headers:{"Cache-Control":"no-store"}}); }
  }
  const origin = request.headers.get("origin") ?? "";
  const headers = new Headers({"Cache-Control":"no-store","Content-Type":"application/json",
    "X-Content-Type-Options":"nosniff","Vary":"Origin"});
  if (!origins.has(origin)) return new Response('{"error":"Origin not allowed."}',{status:403,headers});
  headers.set("Access-Control-Allow-Origin",origin);
  headers.set("Access-Control-Allow-Methods","GET, POST, PUT, OPTIONS");
  headers.set("Access-Control-Allow-Headers","Content-Type, Authorization");
  if (request.method === "OPTIONS") return new Response(null,{status:204,headers});
  try {
    if (!serviceKey || !url) throw new RequestError(503,"Private storage is not configured.");
    const path = new URL(request.url).pathname.replace(/^.*\/cartwala-spiral(?=\/|$)/,"");
    let result;
    if (path === "/sessions" && request.method === "POST") {
      result = await create(request);
      try { await expireAbandoned(); } catch { console.error("Spiral abandoned upload cleanup deferred"); }
    } else {
      const match = path.match(/^\/sessions\/([a-f\d-]{36})(?:\/(seal|finalize|files\/([a-z0-9.-]+)))?$/);
      if (!match || !uuid.test(match[1])) throw new RequestError(404,"Unknown request.");
      const [,id,action,name] = match;
      const session = await authorize(request,id);
      const files = await list(id);
      if (action === "finalize" && request.method === "POST") result = await finalizeCheckout(request,session);
      else if (!action && request.method === "GET") result = {files:files.map((file) => file.name)};
      else if (name && request.method === "PUT") result = await upload(request,session,name,files);
      else if (action === "seal" && request.method === "POST") result = await seal(request,session,files);
      else throw new RequestError(405,"Method not allowed.");
    }
    return new Response(JSON.stringify(result),{headers});
  } catch (error) {
    if (!(error instanceof RequestError)) console.error("Unexpected Spiral upload error");
    return new Response(JSON.stringify({error:error instanceof RequestError ? error.message : "Private upload failed."}),
      {status:error instanceof RequestError ? error.status : 500,headers});
  }
}
