import { createHash } from "node:crypto";
import { readOriginalArchive } from "./photo-original-zip.server";
// Resolve only file IDs saved on this shop's authorized archive rows.
type Lookup = (ids: string[]) => Promise<Response>;
export function trustedLocation(url?: string | null): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.origin === "https://cdn.shopify.com" && !u.username && !u.password;
  } catch { return false; }
}
export const originalLocationsQuery = `query OriginalLocations($ids:[ID!]!) {
  nodes(ids:$ids) { ... on GenericFile { id url fileStatus } }
}`;
export async function originalLocations(ids: string[], lookup: Lookup) {
  const urls = new Map<string,string>();
  const unique = [...new Set(ids.filter(id => /^gid:\/\/shopify\/GenericFile\/\d+$/.test(id)))];
  for (let i = 0; i < unique.length; i += 50) {
    const batch = unique.slice(i,i+50);
    const response = await lookup(batch);
    const payload = await response.json() as {errors?: unknown[], data?: {nodes?: Array<{
      id?: string; url?: string; fileStatus?: string;
    } | null>}};
    if (payload.errors?.length || !Array.isArray(payload.data?.nodes))
      throw new Error("Shopify original file lookup failed.");
    for (const file of payload.data.nodes) {
      if (file?.id && batch.includes(file.id) && file.fileStatus === "READY" && trustedLocation(file.url))
        urls.set(file.id, file.url);
    }
  }
  return urls;
}
export async function downloadOriginal(saved: string | null, refresh: () => Promise<string | undefined>) {
  const read = async (url?: string | null) => {
    if (!trustedLocation(url)) return;
    try {
      const res = await fetch(url, {redirect:"error", signal:AbortSignal.timeout(60000)});
      const limit = 20 * 1024 * 1024;
      if (!res.ok || Number(res.headers.get("content-length")) > limit) {
        await res.body?.cancel();
        return;
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length <= limit && bytes[0] === 80 && bytes[1] === 75) return bytes;
    } catch { /* Retry once with the current location from Shopify. */ }
  };
  const bytes = await read(saved) ?? await read(await refresh());
  if (!bytes) throw new Error("Original ZIP unavailable. Please retry.");
  return bytes;
}

type Archive = { id: string; shop: string; fileId: string | null; url: string | null;
  byteSize: number; photoCount: number; hash: string };
export async function repairLocation(row: Archive, url: string,
  save: (args: {where: {id:string; shop:string; fileId:string; url:string|null; deletedAt:null; hash:string};
    data: {url:string}}) => Promise<{count:number}>) {
  if (!row.fileId || !trustedLocation(url) || row.shop !== "0k9icg-ns.myshopify.com")
    throw new Error("Invalid repair source");
  const bytes = await downloadOriginal(url, async () => url);
  if (bytes.length !== row.byteSize) throw new Error("ZIP size mismatch");
  const { originals } = readOriginalArchive(bytes);
  if (originals.length !== row.photoCount) throw new Error("Photo count mismatch");
  if (createHash("sha256").update(bytes).digest("hex") !== row.hash)
    throw new Error("ZIP digest mismatch");
  const update = await save({where:{id:row.id,shop:row.shop,fileId:row.fileId,
    deletedAt:null,url:row.url,hash:row.hash},data:{url}});
  if (update.count !== 1) throw new Error("Archive changed during verification");
  return {bytes:bytes.length, photos:originals.length};
}
