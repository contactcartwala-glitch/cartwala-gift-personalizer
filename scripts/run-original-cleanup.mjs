import process from "node:process";
import { createHmac } from "node:crypto";
const secret = process.env.SHOPIFY_API_SECRET;
if (!secret) throw new Error("App cleanup secret is unavailable");
const repair = process.argv.includes("--repair-links");
if (repair && process.argv.includes("--dry-run")) throw Error("Conflicting modes");
const timestamp = String(Date.now());
const signature = createHmac("sha256", secret)
  .update(`${timestamp}:photo-original-cleanup:${repair ? "repair-links" : "dry"}`)
  .digest("hex");
const response = await fetch(
  `http://127.0.0.1:${process.env.PORT || 3000}/api/photo-original-cleanup?${repair ? "repairLinks" : "dryRun"}=1`,
  {
    method: "POST",
    headers: {
      "x-cartwala-timestamp": timestamp,
      "x-cartwala-signature": signature,
    },
    signal: AbortSignal.timeout(300000),
  },
);
const result = await response.json();
console.log(JSON.stringify(result));
if (!response.ok || result.dryRun !== !repair || (repair && (result.repairFailures !== 0 || result.repairs?.length !== result.changedUrls)) || result.failed !== 0 || result.deleted !== 0 || result.reachable !== result.scanned || !result.scanned) process.exitCode = 1;
