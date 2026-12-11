type FontSource = { name: string; url: string };
const loadedFonts = new Map<string, Promise<void>>();

export function printFontSources(config: unknown, families: string[]): FontSource[] {
  const value = config && typeof config === "object"
    ? config as { customFonts?: unknown } : {};
  if (!Array.isArray(value.customFonts)) return [];
  const used = new Set(families.map(name => name.trim().toLowerCase()));
  const found = new Map<string, FontSource>();
  for (const entry of value.customFonts) {
    if (!entry || typeof entry !== "object") continue;
    const { name, url } = entry as Partial<FontSource>;
    if (typeof name !== "string" || typeof url !== "string" || !used.has(name.trim().toLowerCase())) continue;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" || !(
        parsed.hostname === "cdn.shopify.com" ||
        parsed.hostname.endsWith(".myshopify.com") ||
        parsed.hostname.endsWith(".shopifycdn.net") ||
        parsed.hostname.endsWith(".shopifycdn.com")
      )) continue;
      found.set(name, { name, url: parsed.toString() });
    } catch { /* Ignore invalid legacy font records. */ }
  }
  return [...found.values()];
}

/** Wait before measuring or drawing text; otherwise canvas silently uses a fallback. */
export async function loadPrintFonts(config: unknown, families: string[]): Promise<void> {
  await Promise.all(printFontSources(config, families).map(font => {
    const key = `${font.name}:${font.url}`;
    let pending = loadedFonts.get(key);
    if (!pending) {
      pending = (async () => {
        const source = `/app/print-asset?url=${encodeURIComponent(font.url)}`;
        const face = new FontFace(font.name, `url(${JSON.stringify(source)})`);
        const ready = await face.load();
        document.fonts.add(ready);
        await document.fonts.load(`700 80px ${JSON.stringify(font.name)}`);
      })().catch(() => {
        loadedFonts.delete(key);
        throw new Error(`The template font “${font.name}” could not be loaded. Try the download again.`);
      });
      loadedFonts.set(key, pending);
    }
    return pending;
  }));
}
