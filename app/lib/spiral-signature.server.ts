import { createPublicKey, createPrivateKey, hkdfSync, sign } from "node:crypto";

export const spiralShop = "0k9icg-ns.myshopify.com";

function signingKey() {
  const a = process.env.CARTWALA_SPIRAL_SIGNING_SEED_A;
  const b = process.env.CARTWALA_SPIRAL_SIGNING_SEED_B;
  const valid = (part?: string): part is string =>
    typeof part === "string" && part.length === 32 && /^[a-f0-9]+$/i.test(part);
  if (!valid(a) || !valid(b) || a.toLowerCase() === b.toLowerCase()) return null;
  const material = Buffer.from(a + b, "hex");
  const seed = Buffer.from(hkdfSync("sha256", material, "cartwala-spiral-export:ed25519:v1", spiralShop, 32));
  material.fill(0);
  const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420","hex"), seed]);
  const key = createPrivateKey({key:der,format:"der",type:"pkcs8"});
  seed.fill(0); der.fill(0);
  return key;
}

export function signSpiralBody(body: string) {
  const key = signingKey();
  return key ? sign(null, Buffer.from(body), key).toString("hex") : null;
}

export function spiralPublicKey() {
  const key = signingKey();
  if (!key) return null;
  const raw = createPublicKey(key).export({format:"jwk"}).x;
  return raw ? Buffer.from(raw,"base64url").toString("hex") : null;
}
