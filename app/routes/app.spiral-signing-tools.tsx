import { useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { spiralShop } from "../lib/spiral-signature.server";

export async function loader({request}: LoaderFunctionArgs) {
  const closed = () => new Response(null, {status:404, headers:{"Cache-Control":"no-store"}});
  if (process.env.CARTWALA_SPIRAL_SIGNING_CHECK !== "1") throw closed();
  const { session } = await authenticate.admin(request);
  if (session.shop !== spiralShop) throw closed();
  return new Response(null, {headers:{"Cache-Control":"private, no-store"}});
}

export default function SpiralSigningTools() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  async function check(publicOnly: boolean) {
    setBusy(true);
    setResult("");
    try {
      const path = "/app/spiral-signing-check" + (publicOnly ? "?operation=public-key" : "");
      const response = await fetch(path, {method:"POST", cache:"no-store", redirect:"error"});
      if (publicOnly && response.status === 200) {
        const value = (await response.json()).publicKey;
        if (typeof value === "string" && /^[0-9a-f]{64}$/.test(value)) {
          setResult(value);
          return;
        }
      }
      setResult(!publicOnly && response.status === 204 ? "PASS" : "Check unavailable");
    } catch {
      setResult("Check unavailable");
    } finally {
      setBusy(false);
    }
  }
  return <main>
    <h1>Spiral signing check</h1>
    <button disabled={busy} onClick={() => check(true)}>Show public key</button>
    <button disabled={busy} onClick={() => check(false)}>Verify signing</button>
    <p role="status">{result}</p>
  </main>;
}
