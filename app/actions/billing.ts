"use server";

import { cookies } from "next/headers";
import { randomUUID } from "node:crypto";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { getDodoClient } from "@/lib/dodo";
import { checkoutRestriction, dodoProductId, type PaidPlan } from "@/lib/billing";
import { PURCHASE_CONVERSION_COOKIE_NAME } from "@/lib/conversion-attribution";

async function getManagedWorkspace(workspaceId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "You must be signed in." } as const;

  const { data: membership } = await supabase
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", user.id)
    .in("role", ["owner", "admin"])
    .maybeSingle();
  if (!membership) return { error: "Only workspace owners and admins can manage billing." } as const;

  const { data: workspace, error } = await supabase
    .from("workspaces")
    .select("id,name,dodo_customer_id,dodo_subscription_id,dodo_environment,plan,subscription_status")
    .eq("id", workspaceId)
    .maybeSingle();
  if (error || !workspace) return { error: "Workspace not found." } as const;
  return { supabase, user, workspace } as const;
}

export async function createCheckoutSession(
  workspaceId: string,
  plan: PaidPlan
): Promise<{ success: true; url: string } | { success: false; error: string }> {
  if (plan !== "solo" && plan !== "team") {
    return { success: false, error: "Choose a valid subscription plan." };
  }
  const productId = dodoProductId(plan);
  if (!productId) return { success: false, error: `Dodo product for the ${plan} plan is not configured.` };

  const result = await getManagedWorkspace(workspaceId);
  if ("error" in result) return { success: false, error: result.error ?? "Workspace access failed." };
  const restriction = checkoutRestriction(
    result.workspace.dodo_subscription_id,
    result.workspace.subscription_status
  );
  if (restriction) return { success: false, error: restriction };

  if (!result.user.email) {
    return { success: false, error: "A verified email address is required for subscription checkout." };
  }

  let dodo: ReturnType<typeof getDodoClient>;
  try {
    dodo = getDodoClient();
  } catch {
    return { success: false, error: "Dodo Payments is not configured." };
  }

  const environment = process.env.DODO_PAYMENTS_ENVIRONMENT === "live_mode" ? "live_mode" : "test_mode";
  let customerId = result.workspace.dodo_environment === environment
    ? result.workspace.dodo_customer_id
    : null;
  if (!customerId) {
    try {
      const customer = await dodo.customers.create({
        email: result.user.email,
        name: result.workspace.name,
        metadata: { workspace_id: workspaceId },
      });
      customerId = customer.customer_id;
      const admin = createAdminClient();
      const { error } = await admin
        .from("workspaces")
        .update({ dodo_customer_id: customerId, dodo_environment: environment })
        .eq("id", workspaceId);
      if (error) throw error;
    } catch (error) {
      console.error("MockAgent: Dodo customer creation failed", error);
      return { success: false, error: "Could not create the Dodo customer." };
    }
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const conversionId = randomUUID();
  const successUrl = new URL("/dashboard?billing=success", appUrl);
  let session;
  try {
    session = await dodo.checkoutSessions.create({
      product_cart: [{ product_id: productId, quantity: 1 }],
      customer: { customer_id: customerId },
      metadata: {
        workspace_id: workspaceId,
        plan,
        reddit_conversion_id: conversionId,
      },
      return_url: successUrl.toString(),
      cancel_url: `${appUrl}/dashboard?billing=cancelled`,
    });
  } catch (error) {
    console.error("MockAgent: Dodo checkout session creation failed", error);
    return { success: false, error: "Could not start checkout. Check Dodo product and API key configuration." };
  }

  if (!session.checkout_url) return { success: false, error: "Dodo did not return a checkout URL." };
  const cookieStore = await cookies();
  cookieStore.set(
    PURCHASE_CONVERSION_COOKIE_NAME,
    `${workspaceId}.${conversionId}`,
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 15 * 60,
    }
  );
  return { success: true, url: session.checkout_url };
}

export async function loadConfirmedPurchaseConversion(
  workspaceId: string,
  conversionId: string
): Promise<
  | { status: "confirmed"; amountUsd: number; plan: PaidPlan }
  | { status: "pending" | "unavailable" }
> {
  if (
    !/^[0-9a-f-]{36}$/i.test(workspaceId) ||
    !/^[0-9a-f-]{36}$/i.test(conversionId)
  ) {
    return { status: "unavailable" };
  }

  const result = await getManagedWorkspace(workspaceId);
  if ("error" in result) return { status: "unavailable" };

  const admin = createAdminClient();
  const { data: purchase, error } = await admin
    .from("dodo_purchase_conversions")
    .select("workspace_id,plan,amount_minor,currency")
    .eq("conversion_id", conversionId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error) {
    console.error("MockAgent: failed to load verified purchase conversion", error.message);
    return { status: "unavailable" };
  }
  if (!purchase) return { status: "pending" };

  if (
    result.workspace.subscription_status !== "active" ||
    result.workspace.plan !== purchase.plan
  ) {
    return { status: "pending" };
  }
  if (
    purchase.currency !== "USD" ||
    !Number.isSafeInteger(purchase.amount_minor) ||
    purchase.amount_minor <= 0 ||
    (purchase.plan !== "solo" && purchase.plan !== "team")
  ) {
    return { status: "unavailable" };
  }

  return {
    status: "confirmed",
    amountUsd: purchase.amount_minor / 100,
    plan: purchase.plan,
  };
}

export async function createBillingPortalSession(
  workspaceId: string
): Promise<{ success: true; url: string } | { success: false; error: string }> {
  const result = await getManagedWorkspace(workspaceId);
  if ("error" in result) return { success: false, error: result.error ?? "Workspace access failed." };
  if (!result.workspace.dodo_customer_id) {
    return { success: false, error: "This workspace has no billing account yet." };
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  let session;
  try {
    session = await getDodoClient().customers.customerPortal.create(
      result.workspace.dodo_customer_id,
      { return_url: `${appUrl}/dashboard` }
    );
  } catch (error) {
    console.error("MockAgent: Dodo customer portal session creation failed", error);
    return { success: false, error: "Could not open the Dodo customer portal." };
  }
  return { success: true, url: session.link };
}
