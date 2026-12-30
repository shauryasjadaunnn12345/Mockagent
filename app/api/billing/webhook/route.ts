import { NextResponse, type NextRequest } from "next/server";
import type { UnwrapWebhookEvent } from "dodopayments/resources/webhooks/webhooks";
import type { Subscription } from "dodopayments/resources/subscriptions";
import { createAdminClient } from "@/lib/supabase/server";
import { getDodoClient } from "@/lib/dodo";
import {
  effectiveWorkspacePlan,
  isTerminalSubscriptionStatus,
  PLAN_LIMITS,
  shouldIgnoreSubscriptionUpdate,
} from "@/lib/billing";
import {
  isVerifiedInitialCheckoutPayment,
  usdAmountFromSuccessfulPayment,
} from "@/lib/verified-purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f-]{36}$/i;

const subscriptionEvents = new Set([
  "subscription.active",
  "subscription.updated",
  "subscription.past_due",
  "subscription.on_hold",
  "subscription.paused",
  "subscription.unpaused",
  "subscription.renewed",
  "subscription.plan_changed",
  "subscription.cancelled",
  "subscription.expired",
  "subscription.failed",
]);

function planForProduct(productId: string): "solo" | "team" | null {
  if (productId === process.env.DODO_PAYMENTS_SOLO_PRODUCT_ID) return "solo";
  if (productId === process.env.DODO_PAYMENTS_TEAM_PRODUCT_ID) return "team";
  return null;
}

async function recordWebhookReceipt(
  admin: ReturnType<typeof createAdminClient>,
  webhookId: string,
  eventType: string
) {
  const { error } = await admin.from("dodo_webhook_events").upsert({
    webhook_id: webhookId,
    event_type: eventType,
    processed_at: new Date().toISOString(),
  });
  if (error) {
    console.error("MockAgent: Dodo webhook idempotency write failed", error.message);
    return NextResponse.json({ error: "Could not record webhook receipt." }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}

export async function POST(request: NextRequest) {
  const webhookId = request.headers.get("webhook-id");
  const signature = request.headers.get("webhook-signature");
  const timestamp = request.headers.get("webhook-timestamp");
  if (!webhookId || !signature || !timestamp || !process.env.DODO_PAYMENTS_WEBHOOK_KEY) {
    return NextResponse.json({ error: "Dodo webhook is not configured." }, { status: 503 });
  }

  const body = await request.text();
  let event: UnwrapWebhookEvent;
  try {
    event = getDodoClient().webhooks.unwrap(body, {
      headers: {
        "webhook-id": webhookId,
        "webhook-signature": signature,
        "webhook-timestamp": timestamp,
      },
    });
  } catch (error) {
    console.warn("MockAgent: Dodo webhook signature verification failed", error);
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: processedEvent, error: lookupError } = await admin
    .from("dodo_webhook_events")
    .select("webhook_id")
    .eq("webhook_id", webhookId)
    .maybeSingle();
  if (lookupError) {
    console.error("MockAgent: Dodo webhook idempotency lookup failed", lookupError.message);
    return NextResponse.json({ error: "Webhook storage is not ready." }, { status: 503 });
  }
  if (processedEvent) return NextResponse.json({ received: true, duplicate: true });

  if (event.type === "payment.succeeded") {
    const conversionId = event.data.metadata?.reddit_conversion_id;
    if (
      typeof conversionId === "string" &&
      UUID_PATTERN.test(conversionId) &&
      process.env.DODO_PAYMENTS_ENVIRONMENT === "live_mode"
    ) {
      const eventAmountUsd = usdAmountFromSuccessfulPayment(event.data);
      if (eventAmountUsd === null) {
        console.warn("MockAgent: payment event is not eligible for purchase conversion tracking.");
      } else {
        let payment;
        try {
          payment = await getDodoClient().payments.retrieve(event.data.payment_id);
        } catch (error) {
          console.error("MockAgent: could not verify Dodo payment for conversion tracking", error);
          return NextResponse.json({ error: "Could not verify the payment." }, { status: 503 });
        }

        const verifiedAmountUsd = usdAmountFromSuccessfulPayment(payment);
        if (
          verifiedAmountUsd === null ||
          payment.payment_id !== event.data.payment_id ||
          payment.total_amount !== event.data.total_amount ||
          verifiedAmountUsd !== eventAmountUsd ||
          payment.metadata?.reddit_conversion_id !== conversionId
        ) {
          console.warn("MockAgent: retrieved payment did not match the successful webhook conversion.");
        } else {
          if (!payment.checkout_session_id) {
            console.warn("MockAgent: payment conversion was not tied to an initial checkout session.");
            return recordWebhookReceipt(admin, webhookId, event.type);
          }

          let checkoutSession;
          try {
            checkoutSession = await getDodoClient().checkoutSessions.retrieve(
              payment.checkout_session_id
            );
          } catch (error) {
            console.error("MockAgent: could not verify the checkout session for purchase conversion", error);
            return NextResponse.json({ error: "Could not verify the checkout session." }, { status: 503 });
          }
          if (!isVerifiedInitialCheckoutPayment(payment, checkoutSession)) {
            console.warn("MockAgent: payment did not match a successful initial checkout session.");
            return recordWebhookReceipt(admin, webhookId, event.type);
          }

          const subscriptionId =
            payment.subscription_id ??
            (payment.subscription_ids.length === 1 ? payment.subscription_ids[0] : null);
          if (!subscriptionId) {
            console.warn("MockAgent: purchase conversion payment had no single subscription.");
          } else {
            let currentSubscription: Subscription;
            try {
              currentSubscription = await getDodoClient().subscriptions.retrieve(subscriptionId);
            } catch (error) {
              console.error("MockAgent: could not verify subscription for purchase conversion", error);
              return NextResponse.json({ error: "Could not verify the subscription." }, { status: 503 });
            }

            const workspaceId = payment.metadata?.workspace_id;
            const plan = planForProduct(currentSubscription.product_id);
            if (
              typeof workspaceId !== "string" ||
              !UUID_PATTERN.test(workspaceId) ||
              currentSubscription.subscription_id !== subscriptionId ||
              (currentSubscription.metadata?.workspace_id &&
                currentSubscription.metadata.workspace_id !== workspaceId) ||
              (currentSubscription.metadata?.reddit_conversion_id &&
                currentSubscription.metadata.reddit_conversion_id !== conversionId) ||
              payment.metadata?.plan !== plan ||
              !plan ||
              currentSubscription.customer.customer_id !== payment.customer.customer_id
            ) {
              console.warn("MockAgent: verified subscription metadata did not match purchase conversion.");
            } else {
              const { data: workspace, error: workspaceError } = await admin
                .from("workspaces")
                .select("id,dodo_customer_id,dodo_subscription_id,plan,subscription_status")
                .eq("id", workspaceId)
                .maybeSingle();
              if (workspaceError) {
                console.error("MockAgent: purchase conversion workspace lookup failed", workspaceError.message);
                return NextResponse.json({ error: "Could not verify the purchase workspace." }, { status: 503 });
              }
              if (
                !workspace ||
                workspace.dodo_customer_id !== payment.customer.customer_id
              ) {
                console.warn("MockAgent: payment customer did not match the conversion workspace.");
              } else if (
                workspace.dodo_subscription_id &&
                workspace.dodo_subscription_id !== subscriptionId
              ) {
                return NextResponse.json({ error: "Purchase subscription is not yet synchronized." }, { status: 503 });
              } else {
                const { data: existingConversion, error: existingConversionError } = await admin
                  .from("dodo_purchase_conversions")
                  .select("payment_id")
                  .eq("conversion_id", conversionId)
                  .maybeSingle();
                if (existingConversionError) {
                  console.error("MockAgent: purchase conversion lookup failed", existingConversionError.message);
                  return NextResponse.json({ error: "Could not check the purchase conversion." }, { status: 503 });
                }
                if (existingConversion) {
                  return recordWebhookReceipt(admin, webhookId, event.type);
                }

                const { error: conversionError } = await admin
                  .from("dodo_purchase_conversions")
                  .insert({
                    conversion_id: conversionId,
                    payment_id: payment.payment_id,
                    workspace_id: workspaceId,
                    plan,
                    amount_minor: payment.total_amount,
                    currency: payment.currency,
                  });
                if (conversionError) {
                  console.error("MockAgent: failed to store verified purchase conversion", conversionError.message);
                  return NextResponse.json({ error: "Could not store purchase conversion." }, { status: 500 });
                }
              }
            }
          }
        }
      }
    }
  }

  if (subscriptionEvents.has(event.type)) {
    const subscription = event.data as Extract<UnwrapWebhookEvent, { type: "subscription.active" }> ["data"];
    let currentSubscription: Subscription;
    try {
      currentSubscription = await getDodoClient().subscriptions.retrieve(subscription.subscription_id);
    } catch (error) {
      console.error("MockAgent: could not refresh subscription state from Dodo", error);
      return NextResponse.json({ error: "Could not verify the current subscription state." }, { status: 503 });
    }

    const metadataWorkspaceId = currentSubscription.metadata?.workspace_id;
    let workspaceId = typeof metadataWorkspaceId === "string" ? metadataWorkspaceId : null;
    const customerId = currentSubscription.customer.customer_id;
    if (!workspaceId) {
      const { data: workspace, error: workspaceLookupError } = await admin
        .from("workspaces")
        .select("id")
        .eq("dodo_customer_id", customerId)
        .maybeSingle();
      if (workspaceLookupError) {
        console.error("MockAgent: Dodo customer workspace lookup failed", workspaceLookupError.message);
        return NextResponse.json({ error: "Could not identify the billing workspace." }, { status: 503 });
      }
      workspaceId = workspace?.id ?? null;
    }

    if (!workspaceId) {
      console.error("MockAgent: Dodo subscription webhook did not identify a workspace", webhookId);
      return NextResponse.json({ error: "Subscription metadata did not identify a workspace." }, { status: 400 });
    }

    const { data: workspace, error: workspaceError } = await admin
      .from("workspaces")
      .select("dodo_customer_id,dodo_subscription_id")
      .eq("id", workspaceId)
      .maybeSingle();
    if (workspaceError) {
      console.error("MockAgent: Dodo subscription workspace lookup failed", workspaceError.message);
      return NextResponse.json({ error: "Could not load billing workspace state." }, { status: 503 });
    }
    if (!workspace) {
      return NextResponse.json({ error: "Subscription workspace does not exist." }, { status: 404 });
    }
    if (workspace.dodo_customer_id && workspace.dodo_customer_id !== customerId) {
      console.error("MockAgent: Dodo subscription customer does not match workspace", workspaceId);
      return NextResponse.json({ error: "Subscription customer does not match its workspace." }, { status: 409 });
    }
    if (shouldIgnoreSubscriptionUpdate(workspace.dodo_subscription_id, currentSubscription.subscription_id)) {
      const { error: recordError } = await admin.from("dodo_webhook_events").upsert({
        webhook_id: webhookId,
        event_type: event.type,
        processed_at: new Date().toISOString(),
      });
      if (recordError) {
        console.error("MockAgent: stale Dodo event receipt could not be recorded", recordError.message);
        return NextResponse.json({ error: "Could not record webhook receipt." }, { status: 500 });
      }
      return NextResponse.json({ received: true, ignored: true, reason: "stale_subscription" });
    }

    const mappedPlan = planForProduct(currentSubscription.product_id);
    if (!mappedPlan) {
      console.error("MockAgent: Dodo subscription product is not mapped to a plan", currentSubscription.product_id);
      return NextResponse.json({ error: "Subscription product is not configured for a MockAgent plan." }, { status: 503 });
    }
    const plan = effectiveWorkspacePlan(mappedPlan, currentSubscription.status);
    const terminalStatus = isTerminalSubscriptionStatus(currentSubscription.status);
    const { error } = await admin
      .from("workspaces")
      .update({
        plan,
        subscription_status: currentSubscription.status,
        dodo_customer_id: customerId,
        dodo_subscription_id: terminalStatus ? null : currentSubscription.subscription_id,
        dodo_environment: process.env.DODO_PAYMENTS_ENVIRONMENT === "live_mode" ? "live_mode" : "test_mode",
        current_period_end: currentSubscription.next_billing_date || null,
        log_retention_days: PLAN_LIMITS[plan].retentionDays,
      })
      .eq("id", workspaceId);
    if (error) {
      console.error("MockAgent: Dodo subscription update failed", error.message);
      return NextResponse.json({ error: "Could not update subscription." }, { status: 500 });
    }
  }

  return recordWebhookReceipt(admin, webhookId, event.type);
}
