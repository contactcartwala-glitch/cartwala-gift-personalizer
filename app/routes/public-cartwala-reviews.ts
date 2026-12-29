import type { LoaderFunctionArgs } from "react-router";
import { reviewBranches, storefrontGoogleReviews } from "../lib/google-reviews.server";
import type { GoogleReviewPayload } from "../lib/google-reviews-api.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const headers = { "Access-Control-Allow-Origin": "https://cartwala.in", "Cache-Control": "no-store" };
  const shop = "0k9icg-ns.myshopify.com";
  const index = Number(new URL(request.url).searchParams.get("branch"));
  const branches = reviewBranches(shop);
  if (branches.length !== 3 || !Number.isInteger(index) || !branches[index])
    return Response.json({ available: false }, { headers, status: 404 });
  const payload = await storefrontGoogleReviews(shop, index) as GoogleReviewPayload | null;
  if (!payload) return Response.json({ available: false }, { headers, status: 503 });
  const reviews = payload.reviews.map(({ reviewer, starRating, comment, createTime }) => ({
    reviewer: { displayName: reviewer?.isAnonymous ? undefined : reviewer?.displayName },
    starRating, comment, createTime,
  }));
  return Response.json({ available: true, branch: branches[index], data: {
    averageRating: payload.averageRating, totalReviewCount: payload.totalReviewCount, reviews,
  } }, { headers });
}
