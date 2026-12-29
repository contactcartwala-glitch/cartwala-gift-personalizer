import { savedLines } from "../lib/saved-print.server";
import { indexedOriginals } from "../lib/archive-index.server";
/* eslint-disable @typescript-eslint/no-explicit-any, no-empty -- Shopify GraphQL and ag-psd payloads are runtime-normalized below. */
import { useMemo, useState } from "react";
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData, useSearchParams } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { crystalPrintFile } from "../lib/crystal-print.client";
import { originalArchiveIds } from "../lib/photo-originals";
import { CARTWALA_SHOP, isCartwalaPhotoPrint, polaroidZipUrls } from "../lib/polaroid-print-layout";
import { spiralExportsEnabled } from "../lib/spiral-export-enabled.server";
import { orderedPrintSize } from "../lib/print-dimensions";
import { printPngWithDpi } from "../lib/png-print-density.client";
import { DESIGN_ATTRIBUTE } from "../lib/signature-day.server";
import { buildSignatureDayPrintPdf } from "../lib/signature-day-print-pdf.client";
import { orderedShirts } from "../lib/signature-day-print-order";
type Attribute = { key: string; value: string };
type PrintItem = {
  orderId: string;
  orderName: string;
  createdAt: string;
  financialStatus: string | null;
  lineItemId: string;
  productTitle: string;
  quantity: number;
  attributes: Attribute[];
  config: unknown;
  cartwalaPhotoPrint?: boolean;
};
type PhotoDesign = {
  i: string;
  l: string;
  x: number;
  y: number;
  w: number;
  h: number;
  m: string;
  ox: number;
  oy: number;
  s: number;
  a: number;
};
type TextDesign = {
  i: string;
  l: string;
  v: string;
  x: number;
  y: number;
  w: number;
  h: number;
  q: "left" | "center" | "right";
  b: boolean;
  z: number;
  c: string;
  f: string;
  a?: number;
};
type Design = {
  v: number;
  r: string;
  o: string;
  p: PhotoDesign[];
  t: TextDesign[];
};
type PhotoLayer = {
  name: string;
  canvas: HTMLCanvasElement;
  mask: HTMLCanvasElement;
  preview: HTMLCanvasElement;
  left: number;
  top: number;
};
const orderLookupMessage = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  if (/read_orders|write_orders|access denied|access scope|permission/i.test(message))
    return "Order access is missing. Add read_orders to Render SCOPES, deploy the Shopify app configuration, then reopen the app and approve the updated permissions.";
  return "Could not load orders for Print Files. Check the Render logs for the order lookup error.";
};
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const orderNumber = new URL(request.url).searchParams.get("order")?.trim() || "";
  const orderQuery = /^#?\d+$/.test(orderNumber) ? `name:#${orderNumber.replace(/^#/, "")}` : null;
  let loadError: string | null = null;
  let payload: any = null;
  try {
    const scopesResponse = await admin.graphql(`#graphql
      query CartwalaGrantedScopes { currentAppInstallation { accessScopes { handle } } }`);
    const scopesPayload = (await scopesResponse.json()) as any;
    if (scopesPayload.errors?.length) throw new Error(scopesPayload.errors[0].message);
    const granted = (scopesPayload.data?.currentAppInstallation?.accessScopes || [])
      .map((scope: { handle: string }) => scope.handle);
    if (!granted.includes("read_orders") && !granted.includes("write_orders")) {
      loadError = "The app has not been granted read_orders. Deploy the Shopify app configuration, then reopen the app and approve the updated permissions.";
    } else if (orderNumber && !orderQuery) {
      loadError = "Enter a Shopify order number, such as #1042.";
    } else {
      const response = await admin.graphql(`#graphql
 query CartwalaPrintOrders($query: String) { orders(first: 50, query: $query, reverse: true, sortKey: CREATED_AT) { nodes { id name createdAt cancelledAt displayFinancialStatus lineItems(first: 100) { nodes { id name title quantity currentQuantity customAttributes { key value } product { id title templateSuffix metafield(namespace: "$app", key: "personalizer_config") { jsonValue } } } } } pageInfo { hasNextPage endCursor } } }`, { variables: { query: orderQuery } });
      payload = (await response.json()) as any;
      if (payload.errors?.length) throw new Error(payload.errors[0].message);
    }
  } catch (error) {
    console.error("Print Files order lookup failed", error);
    loadError = orderLookupMessage(error);
  }
  const items: PrintItem[] = [];
  const spiralOrders = new Map<string, {order:string;line:string;name:string}>();
  // Keep these Cartwala test shirts searchable without hiding other lines in mixed orders.
  const searchOnlyShirts = new Set(["#1044", "#1043", "#1041"]);
  const signatureOrders: Array<{ orderName: string; createdAt: string; financialStatus: string;
    productTitle: string; designId: string }> = [];
  for (const order of payload?.data?.orders?.nodes || [])
    for (const line of order?.lineItems?.nodes || []) {
      const attributes: Attribute[] = Array.isArray(line.customAttributes)
        ? line.customAttributes
        : [];
      const exactCartwalaShop = session.shop === CARTWALA_SHOP;
      const books = attributes.filter(a => a.key === "_SpiralBook");
      if (exactCartwalaShop && spiralExportsEnabled() && !order.cancelledAt &&
          line.currentQuantity > 0 && line.product?.id === "gid://shopify/Product/15688706523321" &&
          books.length === 1 && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(books[0].value))
        spiralOrders.set(line.id,{order:order.id,line:line.id,name:order.name});
      const exactPhotoPrint = exactCartwalaShop && !order.cancelledAt && line.currentQuantity > 0 &&
        isCartwalaPhotoPrint(Object.fromEntries(attributes.map(({key,value}) => [key,value])),line.product?.id);
      const signatureId = attributes.find((a) => a.key === DESIGN_ATTRIBUTE)?.value;
      if (signatureId && exactCartwalaShop && searchOnlyShirts.has(order.name) &&
          orderQuery !== "name:" + order.name) continue;
      if (signatureId) signatureOrders.push({ orderName: order.name, createdAt: order.createdAt,
        financialStatus: order.displayFinancialStatus || "UNKNOWN", productTitle: line.title || line.name,
        designId: signatureId });
      const crystal = /^crystal(?:-heart)?$/.test(line.product?.templateSuffix || "");
      if (crystal && !attributes.some(a => a.key === "_Cartwala Crystal")) attributes.push({ key: "_Cartwala Crystal", value: "true" });
      if (
        !attributes.some((a) =>
          [
            "_Cartwala Personalization",
            "_Cartwala Crystal",
            "_Crystal crop",
            "_Crystal Print JSON",
            "_Cartwala Design ID",
            "_Personalised Preview",
            "_Cartwala Design JSON",
          ].includes(a.key) || /^Print files \d+$/i.test(a.key) || /^_Album print \d+-/.test(a.key),
        )
      )
        continue;
      items.push({
        orderId: order.id,
        orderName: order.name,
        createdAt: order.createdAt,
        financialStatus: order.displayFinancialStatus || null,
        lineItemId: line.id,
        productTitle:
          line.name ||
          line.title ||
          line.product?.title ||
          "Personalised product",
        quantity: exactPhotoPrint ? line.currentQuantity : line.quantity || 1,
        cartwalaPhotoPrint: exactPhotoPrint,
        attributes,
        config: line.product?.metafield?.jsonValue || null,
      });
    }
  const uniqueSignatureOrders = [...new Map(signatureOrders.map((order) =>
    [`${order.orderName}:${order.designId}`, order])).values()];
  let saved: Awaited<ReturnType<typeof prisma.signatureDayDesign.findMany>> = [];
  if (signatureOrders.length) try {
    saved = await prisma.signatureDayDesign.findMany({
      where: { shop: session.shop, id: { in: signatureOrders.map((o) => o.designId) } },
    });
  } catch (error) {
    console.error("Print Files design lookup failed", error);
    loadError = "Orders loaded, but saved designs could not be read. Check the app database and migration log.";
  }
  const designs = Object.fromEntries(saved.map((design) => [design.id, {
    previewUrls: design.previewUrls as Array<{ front: string; back?: string }>,
    printUrls: design.printUrls as Array<{ front: string; back?: string }>,
    sourceUrls: design.sourceUrls as string[],
    shirtSizes: design.shirtSizes as string[],
  }]));
  const originalIds = [...new Set(items.flatMap(item => originalArchiveIds(item.attributes)))];
  let originals: Record<string, { available: boolean; photoCount: number }> = {};
  if (originalIds.length) try {
    const archives = await prisma.photoOriginalArchive.findMany({ where: { shop: session.shop, id: { in: originalIds } } });
    originals = Object.fromEntries(archives.map(archive => [archive.id, { available: Boolean((archive.url || archive.fileId) && !archive.deletedAt), photoCount: archive.photoCount }]));
  } catch (error) {
    console.error("Original photo lookup failed", error);
    loadError = "Original photos could not be loaded. Print downloads are still available.";
  }
  let history: Array<{layered:boolean;line:string;title:string;qty:number;width:number;height:number;parts:number;artwork:number;originals:number;attrs:Record<string,string>}>=[];
  let savedParts: number[] = [];
  if (orderQuery && !loadError && !payload?.data?.orders?.nodes?.length) {
    try {
      history=(await savedLines(session.shop,orderNumber.replace(/^#/,""))).map(r=>({...r,parts:r.parts.length,artwork:r.artwork.length,originals:r.originals.length}));
      savedParts = (await indexedOriginals(session.shop, orderNumber.replace(/^#/, ""))).map(r => r.photoCount);
    } catch { loadError = "Archived originals could not be verified."; }
  }
  return { history, savedParts, items, spiralOrders: [...spiralOrders.values()], signatureOrders: uniqueSignatureOrders, designs, originals, loadError, orderNumber };
};
// Shopify file properties can be serialized [thumbnail, original] pairs.
// Preserve other JSON properties (especially the saved layer layout).
const originalAssetUrl = (value: string) => {
  const valid = (url: unknown): url is string =>
    typeof url === "string" && /^https?:\/\//i.test(url);
  if (valid(value)) return value;
  try {
    const urls: unknown = JSON.parse(value || "null");
    if (Array.isArray(urls)) return [...urls].reverse().find(valid) || "";
  } catch { /* Not a serialized file property. */ }
  return "";
};
const attrMap = (a: Attribute[]) =>
  Object.fromEntries(a.map((x) => [x.key, originalAssetUrl(x.value) || x.value]));
type AlbumPage = { name: string; url: string; index: number };
const albumPrintPages = (attributes: Record<string, string>): AlbumPage[] =>
  Object.entries(attributes).flatMap(([key, value]) => {
    const match = /^_Album print (\d+-(?:front-cover|page|back-cover)\.(?:jpe?g|png))$/i.exec(key);
    if (!match) return [];
    return [{ name: match[1], index: Number(match[1].split("-")[0]), url: originalAssetUrl(value) }];
  }).sort((a, b) => a.index - b.index);
const albumPrintProblem = (pages: AlbumPage[], attributes: Record<string, string>) => {
  const expected = Number(attributes["Album print pages"] || 0);
  if (!pages.length || (expected > 0 && pages.length !== expected) ||
    pages.some((page, index) => !page.url || page.index !== index))
    return "Some album print pages are missing. Download is unavailable until all pages are saved.";
  return "";
};
const numeric = (v: unknown, f: number) => {
  if (v === null || v === undefined || v === "") return f;
  const n = Number(v);
  return Number.isFinite(n) ? n : f;
};
const safeFile = (v: string) =>
  v
    .replace(/[^a-z0-9_-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90) || "cartwala-print";
function fallbackDesign(
  value: unknown,
  attributes: Record<string, string>,
): Design {
  const c = value && typeof value === "object" ? (value as any) : {};
  const photos = [...(Array.isArray(c.photoFields) ? c.photoFields : [])],
    texts = [...(Array.isArray(c.textFields) ? c.textFields : [])];
  const json = (v: string) => {
    try {
      return JSON.parse(v || "{}") || {};
    } catch {
      return {};
    }
  };
  for (const [key, value] of Object.entries(attributes)) {
    const label = key.replace(/^_/, "");
    if (
      /^https?:\/\//i.test(value) &&
      attributes[`_${label} Position`] &&
      !photos.some((f: any) => f.label === label)
    )
      photos.push({ label, x: 50, y: 50, width: 100, height: 100 });
    if (key.startsWith("_") && key.endsWith(" Style")) {
      const label = key.slice(1, -6);
      if (!texts.some((f: any) => f.label === label))
        texts.push({ label, ...json(value) });
    }
  }
  return {
    v: 0,
    r: typeof c.canvasRatio === "string" ? c.canvasRatio : "1:1",
    o: typeof c.overlayUrl === "string" ? c.overlayUrl : "",
    p: photos.map((f: any, i: number) => ({
      i: String(f.id ?? i),
      l: String(f.label || `Photo ${i + 1}`),
      x: numeric(f.x, 50),
      y: numeric(f.y, 50),
      w: numeric(f.width, 24),
      h: numeric(f.height, 24),
      m: String(f.maskUrl || ""),
      ox: 0,
      oy: 0,
      s: 1,
      a: 0,
    })),
    t: texts
      .map((f: any, i: number) => ({
        i: String(f.id ?? i),
        l: String(f.label || `Text ${i + 1}`),
        v: String(
          attributes[`_${String(f.label || `Text ${i + 1}`)}`] ||
            attributes[String(f.label || `Text ${i + 1}`)] ||
            "",
        ),
        x: numeric(f.x, 50),
        y: numeric(f.y, 50),
        w: numeric(f.width, 30),
        h: numeric(f.height, 12),
        q: ["left", "center", "right"].includes(String(f.alignment))
          ? f.alignment
          : "center",
        b: f.fitToBox === true,
        z: numeric(f.fontSize, 60),
        c: String(f.color || "#111111"),
        f: String(
          attributes[`_${String(f.label || `Text ${i + 1}`)} Font`] ||
            f.fontFamily ||
            "Arial",
        ),
      }))
      .filter((t: TextDesign) => t.v.trim()),
  };
}
function getDesign(item: PrintItem) {
  const attributes = attrMap(item.attributes),
    raw = attributes["_Cartwala Design JSON"];
  if (raw)
    try {
      const p = JSON.parse(raw) as Design;
      if (p && Array.isArray(p.p) && Array.isArray(p.t))
        return { design: p, exact: true, attributes };
    } catch {}
  return {
    design: fallbackDesign(item.config, attributes),
    exact: false,
    attributes,
  };
}
const printSourceUrl = (value: string) => /^https?:\/\//i.test(value || "");
const sourceFor = (a: Record<string, string>, photo: PhotoDesign) =>
  [a[`_Cartwala Source ${photo.i}`], a[`_${photo.l}`], a[photo.l]]
    .find((value) => printSourceUrl(value || "")) || "";
const missingPhotos = (design: Design, attributes: Record<string, string>) =>
  design.p.filter((photo) => !sourceFor(attributes, photo));
const hasPrintContent = (design: Design) =>
  design.p.length > 0 || design.t.some((text) => text.v.trim());
const documentSize = (r: string, productTitle = "") => {
  if (/\bmug\b/i.test(productTitle))
    return { width: 2550, height: 1050 };
  const m = /^(\d{1,5}):(\d{1,5})$/.exec(r || "");
  const rw = m ? Math.max(1, Number(m[1])) : 1,
    rh = m ? Math.max(1, Number(m[2])) : 1,
    l = 3000;
  return rw >= rh
    ? { width: l, height: Math.max(1, Math.round((l * rh) / rw)) }
    : { width: Math.max(1, Math.round((l * rw) / rh)), height: l };
};
const assetUrl = (u: string) =>
  u.startsWith("data:") ? u : `/app/print-asset?url=${encodeURIComponent(u)}`;
const loadImage = (u: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("A print asset could not be loaded."));
    i.src = assetUrl(u);
  });
const makeCanvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
};
async function renderPhotoLayer(
  photo: PhotoDesign,
  source: string,
  width: number,
  height: number,
): Promise<PhotoLayer> {
  const preview = makeCanvas(width, height),
    pctx = preview.getContext("2d"),
    empty = makeCanvas(1, 1);
  if (!pctx || !source)
    return {
      name: photo.l || "Photo",
      canvas: empty,
      mask: empty,
      preview,
      left: 0,
      top: 0,
    };
  const image = await loadImage(source),
    sw = (width * photo.w) / 100,
    sh = (height * photo.h) / 100,
    sx = (width * photo.x) / 100,
    sy = (height * photo.y) / 100,
    fit = Math.max(sw / image.naturalWidth, sh / image.naturalHeight),
    scale = Math.max(0.0001, photo.s || 1),
    drawW = image.naturalWidth * fit * scale,
    drawH = image.naturalHeight * fit * scale,
    angle = ((photo.a || 0) * Math.PI) / 180,
    cx = sx + photo.ox * width,
    cy = sy + photo.oy * height,
    boundW =
      Math.abs(drawW * Math.cos(angle)) + Math.abs(drawH * Math.sin(angle)),
    boundH =
      Math.abs(drawW * Math.sin(angle)) + Math.abs(drawH * Math.cos(angle)),
    rawLeft = Math.round(cx - boundW / 2),
    rawTop = Math.round(cy - boundH / 2),
    left = Math.max(0, rawLeft),
    top = Math.max(0, rawTop),
    cropX = Math.max(0, -rawLeft),
    cropY = Math.max(0, -rawTop),
    canvas = makeCanvas(
      Math.min(boundW - cropX, width - left),
      Math.min(boundH - cropY, height - top),
    ),
    ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.translate(boundW / 2 - cropX, boundH / 2 - cropY);
    ctx.rotate(angle);
    ctx.drawImage(image, -drawW / 2, -drawH / 2, drawW, drawH);
  }
  const slotLeft = sx - sw / 2,
    slotTop = sy - sh / 2,
    mask = makeCanvas(canvas.width, canvas.height),
    mctx = mask.getContext("2d");
  if (mctx) {
    mctx.fillStyle = "#000";
    mctx.fillRect(0, 0, mask.width, mask.height);
    mctx.fillStyle = "#fff";
    mctx.fillRect(slotLeft - left, slotTop - top, sw, sh);
    if (photo.m) {
      const shape = await loadImage(photo.m),
        shapeCanvas = makeCanvas(canvas.width, canvas.height),
        sctx = shapeCanvas.getContext("2d");
      if (sctx) {
        sctx.drawImage(shape, slotLeft - left, slotTop - top, sw, sh);
        mctx.globalCompositeOperation = "destination-in";
        mctx.drawImage(shapeCanvas, 0, 0);
        mctx.globalCompositeOperation = "source-over";
      }
    }
  }
  pctx.drawImage(canvas, left, top);
  const fullMask = makeCanvas(width, height),
    fm = fullMask.getContext("2d");
  if (fm) {
    fm.drawImage(mask, left, top);
    pctx.globalCompositeOperation = "destination-in";
    pctx.drawImage(fullMask, 0, 0);
    pctx.globalCompositeOperation = "source-over";
  }
  return { name: photo.l || "Photo", canvas, mask, preview, left, top };
}
const hexColor = (v: string) => {
  const h = /^#([0-9a-f]{6})$/i.exec(v || "")?.[1] || "111111";
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
};
const textLayout = (
  context: CanvasRenderingContext2D,
  text: TextDesign,
  width: number,
  height: number,
) => {
  const boxWidth = (width * numeric(text.w, 30)) / 100,
    boxHeight = (height * numeric(text.h, 12)) / 100,
    baseSize = (numeric(text.z, 60) * width) / 1200,
    family = text.f || "Arial";
  context.font = `700 ${baseSize}px "${family}", sans-serif`;
  const measuredWidth = Math.max(1, context.measureText(text.v).width),
    size = Math.max(
      1,
      baseSize *
        (text.b === true
          ? Math.min(1, boxWidth / measuredWidth, boxHeight / (baseSize * 1.05))
          : 1),
    ),
    alignment = ["left", "center", "right"].includes(String(text.q))
      ? text.q
      : "center";
  return { boxWidth, boxHeight, size, family, alignment };
};
const textCanvas = (text: TextDesign, width: number, height: number) => {
  const c = makeCanvas(width, height),
    x = c.getContext("2d");
  if (!x) return c;
  const { boxWidth, size, family, alignment } = textLayout(
    x,
    text,
    width,
    height,
  );
  x.save();
  x.translate((width * text.x) / 100, (height * text.y) / 100);
  x.rotate((numeric(text.a, 0) * Math.PI) / 180);
  x.fillStyle = text.c || "#111111";
  x.textAlign = text.b === true ? alignment : "center";
  x.textBaseline = "middle";
  x.font = `700 ${size}px "${family}", sans-serif`;
  x.fillText(
    text.v,
    text.b !== true
      ? 0
      : alignment === "left"
        ? -boxWidth / 2
        : alignment === "right"
          ? boxWidth / 2
          : 0,
    0,
  );
  x.restore();
  return c;
};
const psdTextLayer = (t: TextDesign, width: number, height: number) => {
  const probe = document.createElement("canvas").getContext("2d"),
    layout = probe
      ? textLayout(probe, t, width, height)
      : {
          boxWidth: (width * numeric(t.w, 30)) / 100,
          boxHeight: (height * numeric(t.h, 12)) / 100,
          size: (numeric(t.z, 60) * width) / 1200,
          family: t.f || "Arial",
          alignment: "center" as const,
        },
    measuredWidth =
      probe?.measureText(t.v).width || layout.size * t.v.length * 0.6,
    tw = Math.max(
      4,
      Math.ceil(
        t.b === true ? layout.boxWidth : measuredWidth + layout.size * 0.35,
      ),
    ),
    th = Math.max(
      4,
      Math.ceil(t.b === true ? layout.boxHeight : layout.size * 1.45),
    ),
    left = Math.max(0, Math.round((width * t.x) / 100 - tw / 2)),
    top = Math.max(0, Math.round((height * t.y) / 100 - th / 2)),
    canvas = makeCanvas(Math.min(tw, width - left), Math.min(th, height - top)),
    c = canvas.getContext("2d");
  if (c) {
    c.fillStyle = t.c || "#111111";
    c.textAlign = t.b === true ? layout.alignment : "center";
    c.textBaseline = "middle";
    c.font = `700 ${layout.size}px "${layout.family}", sans-serif`;
    c.fillText(
      t.v,
      t.b !== true
        ? canvas.width / 2
        : layout.alignment === "left"
          ? 0
          : layout.alignment === "right"
            ? canvas.width
            : canvas.width / 2,
      canvas.height / 2,
    );
  }
  return {
    name: t.l || "Text",
    canvas,
    left,
    top,
    text: {
      text: t.v,
      transform:
        t.b === true
          ? [1, 0, 0, 1, 0, 0]
          : [1, 0, 0, 1, canvas.width / 2, canvas.height / 2],
      ...(t.b === true
        ? {
            left: 0,
            top: 0,
            right: canvas.width,
            bottom: canvas.height,
            shapeType: "box" as const,
            boxBounds: [0, 0, canvas.width, canvas.height],
          }
        : { shapeType: "point" as const, pointBase: [0, 0] }),
      style: {
        font: { name: layout.family },
        fontSize: (layout.size * 72) / 300,
        fillColor: hexColor(t.c),
      },
      paragraphStyle: { justification: layout.alignment },
    },
  };
};
async function buildPrint(item: PrintItem, keepLayers = true) {
  const { design, exact, attributes } = getDesign(item);
  const missing = missingPhotos(design, attributes);
  if (missing.length || !hasPrintContent(design))
    throw new Error(`Original photos are missing${missing.length ? `: ${missing.map((photo) => photo.l).join(", ")}` : ""}. A complete print file cannot be generated.`);
  if (!exact && attributes["_Personalised Preview"]) {
    const reference = await loadImage(attributes["_Personalised Preview"]);
    design.r = `${reference.naturalWidth}:${reference.naturalHeight}`;
  }
  const { width, height } = orderedPrintSize(attributes) || documentSize(design.r, item.productTitle),
    composite = makeCanvas(width, height),
    ctx = composite.getContext("2d");
  if (!ctx) throw new Error("Print canvas is unavailable.");
  const photoLayers: PhotoLayer[] = [];
  for (const photo of design.p) {
    const source = sourceFor(attributes, photo);
    const layer = await renderPhotoLayer(photo, source, width, height);
    ctx.drawImage(layer.preview, 0, 0);
    if(keepLayers) photoLayers.push(layer);
    else {layer.preview.width=layer.preview.height=1;layer.canvas.width=layer.canvas.height=1;layer.mask.width=layer.mask.height=1;}
  }
  let overlayLayer: { name: string; canvas: HTMLCanvasElement } | null = null;
  if (design.o) {
    const overlay = await loadImage(design.o),
      canvas = makeCanvas(width, height),
      c = canvas.getContext("2d");
    if (c) c.drawImage(overlay, 0, 0, width, height);
    ctx.drawImage(canvas, 0, 0);
    overlayLayer = { name: "Template / Overlay", canvas };
  }
  for (const text of design.t)
    if (text.v.trim()) ctx.drawImage(textCanvas(text, width, height), 0, 0);
  return {
    design,
    exact,
    attributes,
    width,
    height,
    composite,
    photoLayers,
    overlayLayer,
  };
}
const canvasBlob = (
  c: HTMLCanvasElement,
  type = "image/png",
  quality?: number,
) =>
  new Promise<Blob>((resolve, reject) =>
    c.toBlob(
      (b) =>
        b
          ? resolve(b)
          : reject(new Error("Print file could not be generated.")),
      type,
      quality,
    ),
  );
const downloadBlob = (blob: Blob, filename: string) => {
  const u = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = u;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60_000);
};
async function downloadPng(item: PrintItem) {
  const saved = getDesign(item);
  const incomplete = !hasPrintContent(saved.design) || missingPhotos(saved.design, saved.attributes).length > 0;
  if ((!saved.exact || incomplete) && printSourceUrl(saved.attributes["_Personalised Preview"])) {
    const r = await fetch(assetUrl(saved.attributes["_Personalised Preview"]));
    if (!r.ok) throw new Error("Saved preview could not be downloaded.");
    downloadBlob(
      await r.blob(),
      `${safeFile(`${item.orderName}-${item.productTitle}`)}-saved-preview.png`,
    );
    return;
  }
  const p = await buildPrint(item, false);
  downloadBlob(
    await printPngWithDpi(await canvasBlob(p.composite)),
    `${safeFile(`${item.orderName}-${item.productTitle}`)}.png`,
  );
}
async function downloadPsd(item: PrintItem) {
  const saved = getDesign(item);
  if (
    !saved.exact &&
    !window.confirm(
      "This order has no saved layer layout. Download a recovery PSD with the saved preview and separate source layers? Photo positions must be checked in Photoshop before printing.",
    )
  )
    return;
  const p = await buildPrint(item);
  if (!p.photoLayers.length)
    throw new Error(
      "Source photo is missing for this order. A layered PSD cannot be created from the flattened preview alone.",
    );
  const { writePsd } = await import("ag-psd");
  const textLayers = p.design.t
    .filter((t) => t.v.trim())
    .map((t) => psdTextLayer(t, p.width, p.height));
  const photoLayers = p.photoLayers.map((l) => ({
    name: l.name,
    canvas: l.canvas,
    left: l.left,
    top: l.top,
    mask: {
      top: l.top,
      left: l.left,
      bottom: l.top + l.mask.height,
      right: l.left + l.mask.width,
      defaultColor: 0,
      disabled: false,
      positionRelativeToLayer: false,
      fromVectorData: false,
      canvas: l.mask,
    },
  }));
  const children: any[] = [
    ...(p.overlayLayer ? [p.overlayLayer] : []),
    ...photoLayers,
    ...textLayers,
  ];
  if (!p.exact && p.attributes["_Personalised Preview"]) {
    const reference = await loadImage(p.attributes["_Personalised Preview"]);
    const canvas = makeCanvas(p.width, p.height);
    canvas.getContext("2d")?.drawImage(reference, 0, 0, p.width, p.height);
    children.splice(
      0,
      children.length,
      {
        name: "Recovery layers - check layout before printing",
        hidden: true,
        children: [...children],
      },
      { name: "Saved preview reference (flattened)", canvas },
    );
    p.composite.getContext("2d")?.clearRect(0, 0, p.width, p.height);
    p.composite.getContext("2d")?.drawImage(canvas, 0, 0);
  }
  const bytes = writePsd(
    {
      width: p.width,
      height: p.height,
      canvas: p.composite,
      imageResources: {
        resolutionInfo: {
          horizontalResolution: 300,
          horizontalResolutionUnit: "PPI",
          widthUnit: "Inches",
          verticalResolution: 300,
          verticalResolutionUnit: "PPI",
          heightUnit: "Inches",
        },
      },
      children,
    } as any,
    { invalidateTextLayers: true } as any,
  );
  const view =
      bytes instanceof Uint8Array
        ? bytes
        : new Uint8Array(bytes as ArrayBuffer),
    buffer = view.buffer.slice(
      view.byteOffset,
      view.byteOffset + view.byteLength,
    ) as ArrayBuffer;
  downloadBlob(
    new Blob([buffer], { type: "image/vnd.adobe.photoshop" }),
    `${safeFile(`${item.orderName}-${item.productTitle}`)}.psd`,
  );
}
export default function PrintFilesPage() {
  const { history, savedParts, items, spiralOrders, signatureOrders, designs, originals, loadError, orderNumber } = useLoaderData<typeof loader>();
  const [searchParams, setSearchParams] = useSearchParams();
  const [receipt, setReceipt] = useState({search:"", text:""});
  const sendChecked = async (blob: Blob, filename: string, kind: "originals" | "spiral" | "glossy" | "pdf") => {
    if (!blob.size) throw new Error("This file is empty. Please retry.");
    const details: string[] = [];
    let pdfBytes: Uint8Array | undefined;
    if (kind === "pdf") pdfBytes = new Uint8Array(await blob.arrayBuffer());
    else {
      const { unzipSync } = await import("fflate");
      const target = kind === "spiral" ? "book-01/13x19-duplex.pdf" : "sheets/13x19-300dpi.pdf";
      let images = 0, sheets = 0, entries = 0;
      const zip = unzipSync(new Uint8Array(await blob.arrayBuffer()), {filter: entry => {
        if (!entry.name.endsWith("/") && entry.originalSize > 0) {
          entries++;
          if (entry.name.startsWith("sheets/") && /\.jpg$/i.test(entry.name)) sheets++;
          else if (/\.(jpe?g|png|webp|heic|heif|avif|tiff?|bmp|gif)$/i.test(entry.name)) images++;
        }
        return kind !== "originals" && entry.name === target;
      }});
      if (!entries) throw new Error("The ZIP contains no files.");
      details.push(entries + " files");
      if (images) details.push(images + " images");
      if (sheets) details.push(sheets + " sheets");
      if (kind !== "originals") {
        pdfBytes = zip[target];
        if (!pdfBytes?.length) throw new Error("The print PDF is missing from this ZIP.");
      }
    }
    if (pdfBytes) {
      const { PDFDocument } = await import("pdf-lib");
      const pdf = await PDFDocument.load(pdfBytes);
      const pages = pdf.getPages();
      if (!pages.length || pages.some(p => Math.abs(p.getWidth()-936) > 0.1 || Math.abs(p.getHeight()-1368) > 0.1))
        throw new Error("Unexpected PDF sheet size. Check the file before printing.");
      details.push(pages.length + " PDF pages at 13 × 19 in");
    }
    downloadBlob(blob,filename);
    setReceipt({search:searchParams.toString(),text:filename + " · " + details.join(" · ") + " · " + blob.size + " bytes · Download requested"});
  };
  const [working, setWorking] = useState("");
  const [albumProgress, setAlbumProgress] = useState("");
  const grouped = useMemo(() => {
    const m = new Map<string, PrintItem[]>();
    for (const i of items)
      m.set(i.orderName, [...(m.get(i.orderName) || []), i]);
    return [...m.entries()];
  }, [items]);
  const run = async (k: string, task: () => Promise<void>) => {
    if (working) return;
    setReceipt({search:"",text:""});
    setWorking(k);
    try {
      await task();
    } catch (e) {
      window.alert(
        e instanceof Error ? e.message : "Print file generation failed.",
      );
    } finally {
      setWorking("");
      setAlbumProgress("");
    }
  };
  const downloadOriginals = async (item: PrintItem) => {
    const params = new URLSearchParams({ orderId: item.orderId, lineItemId: item.lineItemId });
    const response = await fetch(`/app/original-files?${params}`);
    if (!response.ok) {
      const result = await response.json();
      throw new Error(result.error || "Could not download original photos.");
    }
    await sendChecked(await response.blob(), `${safeFile(item.orderName)}-Original-Photos.zip`,"originals");
  };
  const downloadPolaroid = async (item: PrintItem, pdfOnly = false) => {
    const { buildPolaroidPrintExport } = await import("../lib/polaroid-print-export.client");
    const loadArchive = item.cartwalaPhotoPrint
      ? async (part: number) => {
          const query = new URLSearchParams({orderId:item.orderId,lineItemId:item.lineItemId,part:String(part)});
          return fetch("/app/print-zip-asset?" + query);
        }
      : undefined;
    const bytes = await buildPolaroidPrintExport(attrMap(item.attributes), item.quantity, setAlbumProgress, loadArchive);
    const filename = safeFile(item.orderName + "-" + item.productTitle);
    if (pdfOnly) {
      const {unzipSync} = await import("fflate");
      const path = "sheets/13x19-300dpi.pdf";
      const pdf = unzipSync(bytes,{filter: entry => entry.name === path})[path];
      if (!pdf?.length) throw new Error("No sheet PDF found.");
      await sendChecked(new Blob([new Uint8Array(pdf)], {type:"application/pdf"}),filename+"-13x19.pdf","pdf");
    } else {
      await sendChecked(new Blob([new Uint8Array(bytes)], {type:"application/zip"}),filename+"-photos-and-13x19-sheets-300dpi.zip","glossy");
    }
  };
  const savedNumber=orderNumber.replace(/^#/,"");
  const historicalDownload=async (row:typeof history[number],kind:"pdf"|"zip"|"originals")=>{
    const part=(i:number)=>fetch("/app/saved-print?"+new URLSearchParams({number:savedNumber,line:row.line,
      kind:kind==="originals"?"originals":row.parts?"parts":"artwork",part:String(i)}));
    const name=savedNumber+"-"+safeFile(row.title)+"-"+(history.indexOf(row)+1);
    if(row.parts && kind!=="originals"){
      const {buildPolaroidPrintExport}=await import("../lib/polaroid-print-export.client");
      const bytes=await buildPolaroidPrintExport(row.attrs,row.qty,setAlbumProgress,part);
      if(kind==="pdf"){
        const {unzipSync}=await import("fflate");
        const pdf=unzipSync(bytes,{filter:e=>e.name==="sheets/13x19-300dpi.pdf"})["sheets/13x19-300dpi.pdf"];
        if(!pdf)throw Error("Missing sheet PDF.");
        return sendChecked(new Blob([new Uint8Array(pdf)],{type:"application/pdf"}),name+"-13x19.pdf","pdf");
      }
      return sendChecked(new Blob([new Uint8Array(bytes)],{type:"application/zip"}),name+"-Print.zip","glossy");
    }
    const {savedArtwork}=await import("../lib/saved-print.client");
    let generated:Blob|undefined;
    if(row.layered && kind!=="originals"){
      const item:PrintItem={orderId:"",orderName:savedNumber,createdAt:"",financialStatus:null,
        lineItemId:row.line,productTitle:row.title,quantity:row.qty,config:null,
        attributes:Object.entries(row.attrs).map(([key,value])=>({key,value}))};
      const print=await buildPrint(item,false);
      generated=await printPngWithDpi(await canvasBlob(print.composite));
    }
    const data=await savedArtwork(generated?1:kind==="originals"?row.originals:row.artwork,row.width,row.height,kind,generated?async()=>new Response(generated):part);
    return sendChecked(new Blob([new Uint8Array(data)],{type:kind==="pdf"?"application/pdf":"application/zip"}),
      name+(kind==="pdf"?"-13x19.pdf":kind==="zip"?"-Print.zip":"-Originals.zip"),kind==="zip"?"glossy":kind);
  };
  const downloadAlbum = async (item: PrintItem, format: "zip" | "pdf") => {
    const attributes = attrMap(item.attributes), pages = albumPrintPages(attributes);
    const problem = albumPrintProblem(pages, attributes);
    if (problem) throw new Error(problem);
    const { buildAlbumPrintExport } = await import("../lib/album-print-export.client");
    const bytes = await buildAlbumPrintExport(pages, format, `${item.orderName} ${item.productTitle}`,
      (done, total) => setAlbumProgress(`Preparing ${done}/${total} pages…`));
    downloadBlob(new Blob([new Uint8Array(bytes)], {
      type: format === "zip" ? "application/zip" : "application/pdf",
    }), `${safeFile(`${item.orderName}-${item.productTitle}`)}-print-pages.${format}`);
  };
  const downloadSignaturePdf = async (orderName: string, design: typeof designs[string]) => {
    const pdf = await buildSignatureDayPrintPdf(design);
    const url = URL.createObjectURL(new Blob([new Uint8Array(pdf)], { type: "application/pdf" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeFile(orderName)}-signature-day-A4-print.pdf`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  return (
    <s-page heading="Print Files">
      <s-section heading="Find an order">
        <form key={orderNumber} onSubmit={(event) => {
          event.preventDefault();
          const value = String(new FormData(event.currentTarget).get("order") || "").trim();
          const next = new URLSearchParams(searchParams);
          next.delete("order");
          if (value) next.set("order", value);
          setSearchParams(next);
        }}>
          <label htmlFor="print-order-number">Shopify order number</label>{" "}
          <input id="print-order-number" name="order" placeholder="#1042" defaultValue={orderNumber} />
          {" "}<button type="submit">Find print files</button>
          {orderNumber && <>{" "}<button type="button" onClick={() => {
            const next = new URLSearchParams(searchParams);
            next.delete("order");
            setSearchParams(next);
          }}>Show recent orders</button></>}
        </form>
      </s-section>
      {receipt.text && receipt.search === searchParams.toString() && <p role="status" style={{overflowWrap:"anywhere"}}>{receipt.text}</p>}
      {spiralOrders.map(row => <s-section key={row.line} heading={`${row.name} · Spiral Photo Book`}>
          {Object.entries({pdf:"13 × 19 PDF",print:"Print ZIP",originals:"Original Photos ZIP"}).map(([format,label]) => {
            const key = `${row.line}:spiral:${format}`;
            return <button key={format} type="button" disabled={Boolean(working)} onClick={() => run(key, async () => {
              const res = await fetch("/app/spiral-export", {method:"POST",body:new URLSearchParams({...row,format})});
              const mime = format === "pdf" ? "application/pdf" : "application/zip";
              if (!res.ok || res.headers.get("content-type") !== mime)
                throw new Error("The Spiral print file could not be verified. Please retry.");
              await sendChecked(await res.blob(),`${safeFile(row.name)}-spiral-${format}${format === "pdf" ? ".pdf" : ".zip"}`,format === "print" ? "spiral" : format === "pdf" ? "pdf" : "originals");
            })}>{working === key ? "Preparing print files…" : label}</button>;
          })}
        </s-section>)}
      {loadError && <s-section heading="Print Files needs attention"><s-paragraph>{loadError}</s-paragraph></s-section>}
      {signatureOrders.length > 0 && <s-section heading="Signature Day T-shirts">
        {signatureOrders.map((order) => {
            const design = designs[order.designId];
            return <div key={`${order.orderName}:${order.designId}`} style={{padding: 16, border: "1px solid #ddd", marginBottom: 12}}>
              <strong>{order.orderName} · {order.productTitle}</strong>
              <p>{order.financialStatus} · {design?.printUrls.length || 0} T-shirts</p>
              {design && order.financialStatus === "PAID" ? <>
                <button type="button" disabled={Boolean(working)} onClick={() => run(`${order.orderName}:${order.designId}`, () => downloadSignaturePdf(order.orderName, design))}>
                  {working === `${order.orderName}:${order.designId}` ? "Preparing A4 PDF…" : "Download A4 print PDF (S–XXL)"}
                </button>
                <p>Full-page front, followed by the back print for each T-shirt. Sizes are grouped from S to XXL.</p>
                {orderedShirts(design).map(({shirt, index, size}) =>
                  <div key={index} style={{marginBottom: 14, borderBottom: "1px solid #eee", paddingBottom: 8}}>
                    <strong>{size} · Shirt {index + 1}</strong>
                    <div><a href={shirt.front} target="_blank" rel="noreferrer">Front A4 print</a>{" · "}
                      <a href={design.previewUrls[index].front} target="_blank" rel="noreferrer">T-shirt preview</a></div>
                    {shirt.back && <div><a href={shirt.back} target="_blank" rel="noreferrer">Back A4 print</a></div>}
                    <a href={design.sourceUrls[index]} target="_blank" rel="noreferrer">Original photo</a>
                  </div>)}
              </> : <p>{!design ? "Saved print files not found." : "Files appear after payment."}</p>}
            </div>;
          })}
      </s-section>}
      <s-section heading="Personalised orders">
        <s-paragraph>
          Download a print-ready PNG or an editable layered PSD. PSD keeps full
          customer photos with non-destructive masks, template/overlay and
          editable text as separate layers.
        </s-paragraph>
      </s-section>
      {savedParts.length || history.length ? (
        <s-section heading={`#${orderNumber.replace(/^#/, "")} · Saved files`}>
          <s-paragraph>Archive only. Check current payment and fulfillment in Shopify Orders.</s-paragraph>
          {savedParts.length>0 && <button type="button" style={{padding:12,marginRight:8}} disabled={Boolean(working)}
            onClick={()=>run("all",async()=>{
              const r=await fetch("/app/original-files?archiveNumber="+savedNumber+"&part=all");
              if(!r.ok)throw Error("Original archives could not be verified.");
              await sendChecked(await r.blob(),savedNumber+"-Original-Photos.zip","originals");
            })}>Original Photos ZIP</button>}
          {history.map(row=><div key={row.line} style={{padding:"12px 0"}}>
            <strong>{row.title}</strong>
            {row.artwork>0 && !row.width && <p>Artwork placed at 300 DPI. Confirm dimensions before printing.</p>}
            <div>{(["zip","pdf","originals"] as const).map(k=>{
              if(k==="originals" && savedParts.length)return null;
              const ok=k==="originals"?row.originals:row.parts||row.artwork||row.layered;
              return <button type="button" key={k} disabled={!ok || Boolean(working)} style={{padding:12,marginRight:8}}
                onClick={()=>run(k,()=>historicalDownload(row,k))}>{k==="zip"?"Print ZIP":k==="pdf"?"13 × 19 PDF":"Original Photos ZIP"}{ok?"":" (source missing)"}</button>
            })}</div>
          </div>)}
          {albumProgress && <p>{albumProgress}</p>}
          {savedParts.map((count,i) => <button type="button" key={i} disabled={Boolean(working)}
            style={{padding:12,marginRight:8}} onClick={()=>run("saved-"+i,async()=>{
              const number=orderNumber.replace(/^#/,"");
              const response=await fetch("/app/original-files?archiveNumber="+number+"&part="+(i+1));
              if(!response.ok) throw new Error("Could not verify the original ZIP.");
              await sendChecked(await response.blob(),number+"-Originals-"+(i+1)+".zip","originals");
            })}>Original ZIP {i+1} · {count} photos</button>)}
        </s-section>
      ) : grouped.length === 0 ? (
        <s-section heading="No personalised orders yet">
          <s-paragraph>
            {orderNumber
              ? "No personalised print items were found for this order in the orders Shopify makes available to this app."
              : "Personalised orders appear here once their print details are saved."}
          </s-paragraph>
        </s-section>
      ) : (
        grouped.map(([orderName, orderItems]) => (
          <s-section
            key={orderName}
            heading={`${orderName} · ${new Date(orderItems[0].createdAt).toLocaleString()}`}
          >
            {orderItems.map((item) => {
              const { design, exact, attributes } = getDesign(item);
              const isPolaroid = /polaroid/i.test(item.productTitle + " " + (attributes["Print style"] || ""));
               const isSheetPrint = Boolean(item.cartwalaPhotoPrint) || isPolaroid;
              let polaroidProblem = "";
              if (isSheetPrint) try {
                if (!polaroidZipUrls(attributes).length) polaroidProblem = "Saved print ZIP is missing.";
              } catch (error) { polaroidProblem = error instanceof Error ? error.message : "Saved print ZIP is invalid."; }
              const archiveIds = originalArchiveIds(item.attributes);
              const originalsAvailable = archiveIds.length > 0 && archiveIds.every(id => originals[id]?.available);
              const photoPrintBatch = isSheetPrint || item.attributes.some(attribute => /^Print files \d+$/.test(attribute.key));
              const albumPages = albumPrintPages(attributes);
              const isAlbum = albumPages.length > 0 || Boolean(attributes["Album print pages"]);
              const albumProblem = isAlbum ? albumPrintProblem(albumPages, attributes) : "";
              const missing = missingPhotos(design, attributes);
              const hasSource = design.p.length > 0 && missing.length === 0;
              const complete = hasPrintContent(design) && missing.length === 0;
              const hasPreview = printSourceUrl(attributes["_Personalised Preview"]);
              const previewOnly = (!exact || !complete) && hasPreview;
              const isCrystal = attributes["_Cartwala Crystal"] === "true" || Boolean(attributes["_Crystal crop"]);
              const crystalReady = Boolean(printSourceUrl(attributes["_Personalised Preview"]));
              const pk = `${item.lineItemId}:png`,
                sk = `${item.lineItemId}:psd`;
              return (
                <div
                  key={item.lineItemId}
                  style={{
                    border: "1px solid #ddd",
                    borderRadius: 12,
                    padding: 16,
                    marginBottom: 12,
                    background: "white",
                  }}
                >
                  <div style={{ fontWeight: 700, marginBottom: 6 }}>
                    {item.productTitle}
                  </div>
                  <div
                    style={{ color: "#666", fontSize: 13, marginBottom: 12 }}
                  >
                    Qty {item.quantity} ·{" "}
                    {isSheetPrint
                      ? polaroidProblem || `${attributes["Number of prints"] || ""} prints per pack · ${attributes["Print size"] || ""} · 300 DPI · 13 × 19 inch sheets`
                      : isAlbum
                      ? albumProblem || `${albumPages.length} album print pages ready · Covers included`
                      : isCrystal
                      ? crystalReady ? "Saved customer crystal preview ready · 300 DPI · PSD + JPG" : "Saved crystal preview missing — export unavailable"
                      : exact && complete
                      ? "Layer data ready"
                      : hasSource ? "Recovery PSD only — check layout before printing" : "Original photos missing — print export unavailable"}
                    {!isSheetPrint && !isAlbum && missing.length > 0 ? ` (${missing.length}/${design.p.length})` : ""}
                  </div>
                  {photoPrintBatch && <div style={{ marginBottom: 12 }}>
                    <button type="button" disabled={Boolean(working) || !originalsAvailable}
                      onClick={() => run(`${item.lineItemId}:originals`, () => downloadOriginals(item))}
                      style={{ background: "#111", color: "white", border: 0, borderRadius: 8, padding: "11px 18px", fontWeight: 700, opacity: originalsAvailable ? 1 : 0.45 }}>
                      {working === `${item.lineItemId}:originals` ? "Preparing originals…" : "Download Originals ZIP"}
                    </button>
                    <p style={{ fontSize: 13, color: "#666", marginBottom: 0 }}>
                      {originalsAvailable ? "Unedited uploaded files, saved once per photo. Download your backup before the 30-day retention period after fulfillment ends."
                        : archiveIds.length ? "Originals are unavailable or the retention period has ended." : "Original photos were not saved for this older order."}
                    </p>
                  </div>}
                  {isSheetPrint ? <>
                    <button type="button" disabled={Boolean(working) || Boolean(polaroidProblem)} onClick={() => run(`${item.lineItemId}:sheetpdf`, () => downloadPolaroid(item,true))} style={{padding:"10px",marginRight:8}}>{working === `${item.lineItemId}:sheetpdf` ? albumProgress || "Preparing PDF…" : "Download 13 × 19 PDF"}</button>
                    <button type="button" disabled={Boolean(working) || Boolean(polaroidProblem)}
                      onClick={() => run(`${item.lineItemId}:polaroid`, () => downloadPolaroid(item))}
                      style={{ background: "#ff6200", color: "white", border: 0, borderRadius: 8,
                        padding: "11px 18px", fontWeight: 700, cursor: "pointer", opacity: polaroidProblem ? 0.45 : 1 }}>
                      {working === `${item.lineItemId}:polaroid` ? albumProgress || "Preparing print ZIP…" : "Download Photos + 13 × 19 Sheets (ZIP)"}
                    </button>
                    <p style={{ fontSize: 13, color: "#666" }}>
                      ZIP includes ordered-size photos, 13 × 19 inch JPG sheets and one print-ready PDF at 300 DPI, with 3 mm cutting gaps. Print at 100% / Actual size.
                    </p>
                  </> : isCrystal ? <>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      {(["jpg", "psd"] as const).map(format => <button key={format} type="button"
                        disabled={Boolean(working) || !crystalReady}
                        onClick={() => run(`${item.lineItemId}:${format}`, async () => downloadBlob(await crystalPrintFile(attributes, format), `${safeFile(`${item.orderName}-${item.productTitle}`)}-300dpi.${format}`))}
                        style={{ background: format === "jpg" ? "#ff6200" : "#111", color: "white", border: 0, borderRadius: 8, padding: "11px 18px", fontWeight: 700, opacity: crystalReady ? 1 : .45 }}>
                        {working === `${item.lineItemId}:${format}` ? "Preparing artwork…" : `Download ${format.toUpperCase()}`}
                      </button>)}
                      <button type="button" disabled={Boolean(working) || !printSourceUrl(attributes["Original photo"])}
                        onClick={() => run(`${item.lineItemId}:original`, async () => {
                          const response = await fetch(assetUrl(attributes["Original photo"]));
                          if (!response.ok) throw new Error("Original photo could not be downloaded.");
                          const original = await response.blob();
                          const extension = original.type.includes("png") ? "png" : original.type.includes("webp") ? "webp" : "jpg";
                          downloadBlob(original, `${safeFile(`${item.orderName}-${item.productTitle}`)}-original.${extension}`);
                        })}
                        style={{ background: "#111", color: "white", border: 0, borderRadius: 8, padding: "11px 18px", fontWeight: 700, opacity: printSourceUrl(attributes["Original photo"]) ? 1 : .45 }}>
                        {working === `${item.lineItemId}:original` ? "Downloading original…" : "Download Original Photo"}
                      </button>
                    </div>
                    <p style={{ fontSize: 13, color: "#666" }}>Full saved customer preview, including the crystal, background and photo placement. Original preview pixels and aspect ratio are preserved at 300 DPI. PSD has separate background, crystal, masked photo and message layers, plus hidden source and approved-preview references.</p>
                  </> : isAlbum ? <>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      {(["zip", "pdf"] as const).map((format) => <button
                        key={format} type="button"
                        disabled={Boolean(working) || Boolean(albumProblem)}
                        onClick={() => run(`${item.lineItemId}:${format}`, () => downloadAlbum(item, format))}
                        style={{ background: format === "zip" ? "#ff6200" : "#111", color: "white",
                          border: 0, borderRadius: 8, padding: "11px 18px", fontWeight: 700,
                          cursor: "pointer", opacity: albumProblem ? 0.45 : 1 }}
                      >{working === `${item.lineItemId}:${format}`
                          ? albumProgress || "Preparing album…"
                          : format === "zip" ? "Download All Print Pages (ZIP)" : "Download Print PDF"}</button>)}
                    </div>
                    <p style={{ fontSize: 13, color: "#666" }}>
                      Full-resolution saved artwork, in page order. PDF uses 300 DPI. These pages are flattened images; editable PSD layers were not saved.
                    </p>
                    <details>
                      <summary style={{ cursor: "pointer" }}>View {albumPages.length} saved pages</summary>
                      <ol style={{ maxHeight: 260, overflow: "auto", lineHeight: 1.8 }}>
                        {albumPages.map((page) => <li key={page.name}>
                          {page.url ? <a href={page.url} target="_blank" rel="noreferrer">{page.name}</a> : `${page.name} — missing`}
                        </li>)}
                      </ol>
                    </details>
                  </> : <>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() => run(pk, () => downloadPng(item))}
                      disabled={Boolean(working) || (!complete && !hasPreview)}
                      style={{
                        background: "#ff6200",
                        color: "white",
                        border: 0,
                        borderRadius: 8,
                        padding: "11px 18px",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      {working === pk ? "Generating PNG…" : previewOnly ? "Download Saved Preview" : "Download PNG"}
                    </button>
                    <button
                      type="button"
                      onClick={() => run(sk, () => downloadPsd(item))}
                      disabled={Boolean(working) || !hasSource}
                      style={{
                        background: "#111",
                        color: "white",
                        border: 0,
                        borderRadius: 8,
                        padding: "11px 18px",
                        fontWeight: 700,
                        cursor: "pointer",
                        opacity: !hasSource ? 0.45 : 1,
                      }}
                    >
                      {working === sk ? "Generating PSD…" : "Download PSD"}
                    </button>
                  </div>
                  </>}
                </div>
              );
            })}
          </s-section>
        ))
      )}
    </s-page>
  );
}
export const headers: HeadersFunction = (args) => boundary.headers(args);
