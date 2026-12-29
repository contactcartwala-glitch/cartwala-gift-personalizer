import { selectAssets, type SavedLine } from "./saved-print.server";
import prisma from "../db.server";
import { unauthenticated } from "../shopify.server";
import { repairLocation, originalLocations, originalLocationsQuery } from "./original-locations.server";
import { originalArchiveIds, originalsDeleteAfter } from "./photo-originals";

type SavedOrder = {
  name: string;
  id: string;
  displayFulfillmentStatus: string;
  closedAt: string | null;
  cancelledAt: string | null;
  fulfillments: Array<{ createdAt: string; status: string }>;
  lineItems: {
    nodes: SavedLine[];
    pageInfo: { hasNextPage: boolean };
  };
};
type OriginalOrdersPayload = { errors?: Array<{ message: string }>; data?: {
  orders?: { nodes: SavedOrder[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
  order?: SavedOrder | null;
} };
const completedAt = (order: SavedOrder) => {
  if (order.cancelledAt) return new Date(order.cancelledAt);
  if (order.displayFulfillmentStatus !== "FULFILLED") return null;
  const dates = order.fulfillments
    .filter((f) => f.status === "SUCCESS")
    .map((f) => Date.parse(f.createdAt));
  if (order.closedAt) dates.push(Date.parse(order.closedAt));
  const latest = dates.filter(Number.isFinite);
  return latest.length ? new Date(Math.max(...latest)) : null;
};
const fields = `id name displayFulfillmentStatus closedAt cancelledAt fulfillments { createdAt status }
  lineItems(first:100) { nodes { id title currentQuantity product { id } customAttributes { key value } } pageInfo { hasNextPage } }`;
export async function cleanupPhotoOriginals(dryRun = true, now = new Date(), repairLinks = false) {
  if (!dryRun) throw new Error("Original photo deletion is disabled.");
  const shops = await prisma.photoOriginalArchive.findMany({
    distinct: ["shop"],
    select: { shop: true },
  });
  const result = { dryRun: !repairLinks, ...(repairLinks ? {repairs: [] as Array<{bytes:number; photos:number}>, repairFailures:0} : {}), shops: shops.length, scanned: 0, reachable: 0, changedUrls: 0, unavailableOrders: 0, heldArchives: 0, eligible: 0, deleted: 0, failed: 0 };
  for (const { shop } of shops) {
    try {
      const { admin } = await unauthenticated.admin(shop);
      const archives = await prisma.photoOriginalArchive.findMany({
        where: { shop, deletedAt: null },
        include: { orders: true },
      });
      result.scanned += archives.length;
      const before = result.reachable;
      const urls = await originalLocations(archives.map(a => a.fileId || ""), ids =>
        admin.graphql(originalLocationsQuery, { variables: { ids } }));
      const pending: typeof archives = [];
      for (let i = 0; i < archives.length; i += 5) {
        await Promise.all(archives.slice(i,i+5).map(async archive => {
          const url = urls.get(archive.fileId || "");
          if (!url) return;
          if (archive.url !== url) {
            result.changedUrls++;
            if (repairLinks && shop === "0k9icg-ns.myshopify.com") pending.push(archive);
          }
          const head = await fetch(url, {method:"HEAD",redirect:"error",signal:AbortSignal.timeout(10000)});
          if (head.ok && head.headers.get("content-length") !== "0") result.reachable++;
        }));
      }
      for (const row of pending) {
        try {
          const verified = await repairLocation(row, urls.get(row.fileId!)!,
            args => prisma.photoOriginalArchive.updateMany(args));
          result.repairs!.push(verified);
        } catch (error) {
          result.repairFailures = (result.repairFailures ?? 0) + 1;
          const reason = error instanceof Error ? error.message : "";
          console.error("Original link kept:", /^(ZIP size mismatch|Photo count mismatch|ZIP digest mismatch|Archive changed during verification)$/.test(reason) ? reason : "verification unavailable");
        }
      }
      if (result.repairFailures) throw new Error("Some original links were not repaired.");
      if (result.reachable - before !== archives.length) throw new Error("Original file missing or unreachable.");
      const byId = new Map(archives.map((archive) => [archive.id, archive]));
      const orders: SavedOrder[] = [];
      let after: string | null = null;
      do {
        const response: Response = await admin.graphql(
          `
          query CartwalaOriginalRetentionOrders($after: String, $query: String!) {
            orders(first:10,after:$after,query:$query,sortKey:CREATED_AT,reverse:true) {
              nodes { ${fields} } pageInfo { hasNextPage endCursor }
            }
          }`,
          {
            variables: {
              after,
              query: `created_at:>=${new Date(now.getTime() - 60 * 86400000).toISOString()}`,
            },
          },
        );
        const json: OriginalOrdersPayload = await response.json();
        if (json.errors?.length || !json.data?.orders)
          throw new Error("Original retention order lookup failed.");
        orders.push(...json.data.orders.nodes);
        if (orders.length > 5000)
          throw new Error("Order scan exceeded its safe limit.");
        after = json.data.orders.pageInfo.hasNextPage
          ? json.data.orders.pageInfo.endCursor
          : null;
      } while (after);
      const canonical = (id: string) => /^\d+$/.test(id) ? "gid://shopify/Order/" + id : id;
      const unavailable = new Set<string>();
      const seenOrders = new Set(orders.map((order) => order.id));
      const linkedIds = [
        ...new Set(
          archives.flatMap((archive) =>
            archive.orders.map((order) => canonical(order.orderId)),
          ),
        ),
      ];
      for (const id of linkedIds.filter((id) => !seenOrders.has(id))) {
        if (!/^gid:\/\/shopify\/Order\/\d+$/.test(id)) {
          unavailable.add(id);
          continue;
        }
        const response: Response = await admin.graphql(
          `query CartwalaOriginalRetentionOrder($id: ID!) { order(id:$id) { ${fields} } }`,
          { variables: { id } },
        );
        const json: OriginalOrdersPayload = await response.json();
        if (json.errors?.length || !json.data || json.data.order === undefined)
          throw new Error("Linked order API failure; originals retained.");
        if (json.data.order === null) {
          unavailable.add(id);
          continue;
        }
        if (json.data.order.id !== id) throw new Error("Unexpected linked order.");
        orders.push(json.data.order);
      }
      result.unavailableOrders += unavailable.size;
      const held = new Set(archives.filter(a =>
        a.orders.some(link => unavailable.has(canonical(link.orderId)))
      ).map(a => a.id));
      result.heldArchives += held.size;
      const dates = new Map(orders.map(o => [o.id, completedAt(o)]));
      for (const archive of archives) {
        for (const link of archive.orders) {
          link.completedAt = dates.get(canonical(link.orderId)) ?? null;
        }
      }
      for (const order of orders) {
        if (order.lineItems.pageInfo.hasNextPage)
          throw new Error("Order items are incomplete; originals retained.");
        if(repairLinks && shop==="0k9icg-ns.myshopify.com" && /^#\d+$/.test(order.name)){
          const lines = order.cancelledAt ? [] : order.lineItems.nodes.filter(l=>l.currentQuantity>0).map(selectAssets).filter(l=>l.customAttributes.length);
          if(lines.length) await prisma.savedPrintOrder.upsert({
            where:{shop_orderId:{shop,orderId:order.id}},
            create:{shop,orderId:order.id,number:order.name.slice(1),lines},update:{lines}
          });
          else await prisma.savedPrintOrder.updateMany({where:{shop,orderId:order.id},data:{lines:[]}});
        }
        const ids = [
          ...new Set(
            order.lineItems.nodes.flatMap((line) =>
              originalArchiveIds(line.customAttributes),
            ),
          ),
        ];
        if (repairLinks && shop === "0k9icg-ns.myshopify.com" && ids.length &&
            ids.every(id => byId.has(id)) && /^#\d{1,15}$/.test(order.name)) {
          const orderId = order.id;
          await prisma.$transaction(async tx => {
            for (const archiveId of ids) {
              await tx.photoOriginalArchiveOrder.upsert({
                where:{archiveId_orderId:{archiveId,orderId}},
                create:{archiveId,orderId,completedAt:completedAt(order)},update:{}
              });
            }
            await tx.originalArchiveIndex.upsert({
              where:{shop_orderId:{shop,orderId}},
              create:{shop,orderId,number:order.name.slice(1),archiveIds:ids},update:{}
            });
          });
        }
        for (const archiveId of ids)
          if (byId.has(archiveId)) {
            const date = completedAt(order);
            const links = byId.get(archiveId)!.orders;
            if (!links.some(link => canonical(link.orderId) === order.id))
              links.push({ archiveId, orderId: order.id, completedAt: date });
          }
      }
      for (const archive of archives) {
        if (held.has(archive.id)) continue;
        const deadline = originalsDeleteAfter(archive);
        if (deadline && deadline <= now) result.eligible++;
      }
    } catch (error) {
      result.failed++;
      console.error(
        "Original photo retention failed for shop",
        shop,
        error instanceof Error ? error.message : "Unknown error",
      );
    }
  }
  return result;
}
