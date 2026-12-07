import { randomBytes } from "node:crypto";
import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { signSpiralBody, spiralPublicKey, spiralShop } from "../lib/spiral-signature.server";

const endpoint = "https://dcxltdwmbgvrqyegomwm.supabase.co/functions/v1/cartwala-spiral/signing-check";
const reply = (status: number) => new Response(null, {status, headers: {"Cache-Control":"no-store"}});

export async function action({request}: ActionFunctionArgs) {
  if (process.env.CARTWALA_SPIRAL_SIGNING_CHECK !== "1" || request.method !== "POST") return reply(404);
  const {session} = await authenticate.admin(request);
  if (session.shop !== spiralShop) return reply(404);
  if (new URL(request.url).searchParams.get("operation") === "public-key") {
    const publicKey = spiralPublicKey();
    return publicKey ? Response.json({publicKey}, {headers:{"Cache-Control":"private, no-store"}}) : reply(503);
  }
  const challenge = {aud:"cartwala-spiral-signing-smoke-v1", shop:spiralShop,
    exp:Math.floor(Date.now()/1000)+30, nonce:randomBytes(32).toString("hex")};
  const body = JSON.stringify(challenge);
  const signature = signSpiralBody(body);
  if (!signature) return reply(503);
  const probe = (payload: string) => fetch(endpoint, {method:"POST", redirect:"error",
    signal:AbortSignal.timeout(5000), body:payload,
    headers:{"Content-Type":"application/json","x-spiral-signature":signature}});
  try {
    if ((await probe(body)).status !== 204) return reply(503);
    const altered = JSON.stringify({...challenge, nonce:randomBytes(32).toString("hex")});
    return reply((await probe(altered)).status === 403 ? 204 : 503);
  } catch { return reply(503); }
}
