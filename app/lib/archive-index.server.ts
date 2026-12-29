import prisma from "../db.server";
export async function indexedOriginals(shop:string, number:string) {
  if (shop !== "0k9icg-ns.myshopify.com" || !/^\d{1,15}$/.test(number)) return [];
  const index = await prisma.originalArchiveIndex.findUnique({where:{shop_number:{shop,number}}});
  if (!index || index.shop !== shop || index.number !== number || !index.archiveIds.length) return [];
  const rows = await prisma.photoOriginalArchive.findMany({where:{
    shop, id:{in:index.archiveIds}, deletedAt:null, orders:{some:{orderId:index.orderId}}
  }});
  if (rows.length !== index.archiveIds.length) throw new Error("Archive links incomplete.");
  return index.archiveIds.map(id => rows.find(row => row.id === id)!);
}
