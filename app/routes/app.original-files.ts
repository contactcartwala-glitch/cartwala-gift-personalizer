import { createHash } from "node:crypto";
import { indexedOriginals } from "../lib/archive-index.server";
import { readOriginalArchive } from "../lib/photo-original-zip.server";
import { downloadOriginal, originalLocations, originalLocationsQuery } from "../lib/original-locations.server";
import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { originalArchiveIds } from "../lib/photo-originals";
import { mergeOriginalArchives } from "../lib/photo-original-zip.server";
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const query = new URL(request.url).searchParams;
  const orderId = query.get("orderId"),
    lineId = query.get("lineItemId");
  try {
    const number = query.get("archiveNumber");
    if (number !== null) {
      const part = query.get("part") || "";
      if (part!=="all" && !/^[1-9]\d{0,3}$/.test(part)) throw new Error("Invalid archive part.");
      const scopes = await admin.graphql("query ArchiveAccess { currentAppInstallation { accessScopes { handle } } }");
      const access = await scopes.json() as {data?:{currentAppInstallation?:{accessScopes?:Array<{handle:string}>}}};
      if (!access.data?.currentAppInstallation?.accessScopes?.some(s=>["read_orders","write_orders"].includes(s.handle)))
        throw new Error("Order access required.");
      const rows=await indexedOriginals(session.shop,number);
      if(!rows.length)throw Error("No saved archives.");
      const verified:Uint8Array[]=[];
      for(const row of part==="all"?rows:[rows[Number(part)-1]]) {
      if (!row?.fileId) throw new Error("Saved archive unavailable.");
      const bytes = await downloadOriginal(row.url, async () => {
        const urls = await originalLocations([row.fileId!], ids=>admin.graphql(originalLocationsQuery,{variables:{ids}}));
        return urls.get(row.fileId!);
      });
      if (bytes.length !== row.byteSize || createHash("sha256").update(bytes).digest("hex") !== row.hash ||
          readOriginalArchive(bytes).originals.length !== row.photoCount)
        throw new Error("Saved archive verification failed.");
      verified.push(bytes);
      }
      const combined=part==="all"?mergeOriginalArchives(verified):verified[0];
      return new Response(new Uint8Array(combined),{headers:{"Content-Type":"application/zip",
        "Content-Disposition":'attachment; filename="'+number+'-Originals-'+part+'.zip"',
        "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
    }
    const response = await admin.graphql(
      `#graphql
      query CartwalaOriginalOrder($id: ID!) { order(id: $id) { name lineItems(first:100) { nodes { id customAttributes { key value } } } } }`,
      { variables: { id: orderId } },
    );
    const json = await response.json() as { errors?: unknown[]; data?: { order?: { name: string;
      lineItems: { nodes: Array<{ id: string; customAttributes: Array<{ key: string; value: string }> }> } } } };
    if (json.errors?.length) throw new Error("Order access failed.");
    const line = json.data?.order?.lineItems?.nodes?.find(
      (item: { id: string }) => item.id === lineId,
    );
    const ids = originalArchiveIds(line?.customAttributes || []);
    if (!ids.length)
      throw new Error("Original photos were not saved for this order.");
    const rows = await prisma.photoOriginalArchive.findMany({
      where: { shop: session.shop, id: { in: ids } },
    });
    if (
      rows.length !== ids.length ||
      rows.some((row) => row.deletedAt || (!row.url && !row.fileId))
    )
      throw new Error(
        "Original photos are unavailable or their retention period has ended.",
      );
    const archives: Uint8Array[] = [];
    for (const id of ids) {
      const row = rows.find((entry) => entry.id === id)!;
      archives.push(await downloadOriginal(row.url, async () => {
        if (!row.fileId) return;
        const urls = await originalLocations([row.fileId], ids =>
          admin.graphql(originalLocationsQuery, { variables: { ids } }));
        return urls.get(row.fileId);
      }));
    }
    const result = mergeOriginalArchives(archives);
    const name = String(json.data?.order?.name || orderId).replace(/[^a-z0-9_-]/gi, "");
    return new Response(new Uint8Array(result), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="Cartwala-${name}-Original-Photos.zip"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Could not download originals",
      },
      { status: 400 },
    );
  }
};
