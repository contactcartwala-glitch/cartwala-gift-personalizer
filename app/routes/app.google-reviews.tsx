import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { authenticate } from "../shopify.server";
import { reviewBranches, googleReviewsConfigured, googleReviewSnapshot, syncGoogleReviews } from "../lib/google-reviews.server";
import type { GoogleReviewPayload } from "../lib/google-reviews-api.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const branches = await Promise.all(reviewBranches(session.shop).map(async (name, index) => {
    const snapshot = await googleReviewSnapshot(session.shop, index);
    const payload = snapshot?.payload as GoogleReviewPayload | undefined;
    return { name, count: payload?.reviews.length ?? 0, rating: payload?.averageRating,
      updated: snapshot?.fetchedAt.toISOString() };
  }));
  return { configured: googleReviewsConfigured(session.shop), branches };
};
export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  if (form.get("intent") !== "sync") return { error: "Unknown action", success: false };
  try { await Promise.all(reviewBranches(session.shop).map((_, index) => syncGoogleReviews(session.shop, index))); return { success: true, error: "" }; }
  catch (error) { return { success: false, error: error instanceof Error ? error.message : "Refresh failed" }; }
};
export default function GoogleReviews() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  return <s-page heading="Google Reviews">
    <s-section heading="Business Profile connection">
      <s-stack gap="base">
        <s-badge tone={data.configured ? "success" : "warning"}>{data.configured ? "Configured" : "Setup required"}</s-badge>
        <s-paragraph>Display your shop’s Google reviews on your storefront using your own app.</s-paragraph>
        {!data.configured && <s-banner heading="Connect Google Business Profile" tone="info">
          Configure your approved Google Cloud project and the shop owner’s Google sign-in on the server. The Maps link alone cannot retrieve every review. Do not enter passwords or tokens here.
        </s-banner>}
        {data.branches.map(b => <s-paragraph key={b.name}>{b.name} · {b.count} reviews loaded{b.rating !== undefined ? " · " + b.rating + "/5" : ""}{b.updated ? " · " + new Date(b.updated).toLocaleString() : ""}</s-paragraph>)}
        {actionData?.error && <s-banner tone="critical">{actionData.error}</s-banner>}
        {actionData?.success && <s-banner tone="success">Google reviews refreshed.</s-banner>}
        <Form method="post"><input type="hidden" name="intent" value="sync" /><s-button type="submit" variant="primary" disabled={!data.configured || navigation.state !== "idle"}>Refresh reviews</s-button></Form>
      </s-stack>
    </s-section>
    <s-section heading="Show on your website"><s-paragraph>The homepage displays each branch separately after a successful refresh. All star ratings are included.</s-paragraph></s-section>
  </s-page>;
}
