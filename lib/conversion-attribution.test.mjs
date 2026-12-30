import assert from "node:assert/strict";
import test from "node:test";
import { isNewSignupFromIntent } from "./conversion-attribution.ts";
import {
  isVerifiedInitialCheckoutPayment,
  usdAmountFromSuccessfulPayment,
} from "./verified-purchase.ts";

test("attributes a recently created OAuth account to a signup intent", () => {
  const now = Date.parse("2026-12-31T00:00:00.000Z");
  assert.equal(
    isNewSignupFromIntent(
      "2026-12-30T23:59:58.000Z",
      String(now - 5_000),
      now
    ),
    true
  );
});

test("does not attribute old accounts or expired signup intents", () => {
  const now = Date.parse("2026-12-31T00:00:00.000Z");
  assert.equal(
    isNewSignupFromIntent(
      "2026-12-30T23:30:00.000Z",
      String(now - 5_000),
      now
    ),
    false
  );
  assert.equal(
    isNewSignupFromIntent(
      "2026-12-30T23:40:00.000Z",
      String(now - 20 * 60 * 1000),
      now
    ),
    false
  );
  assert.equal(isNewSignupFromIntent("not-a-date", "not-a-time", now), false);
});

test("converts verified USD payments from minor units using the actual total", () => {
  const payment = {
    currency: "USD",
    is_multi_subscription: false,
    is_update_payment_method: false,
    status: "succeeded",
    total_amount: 1900,
  };
  assert.equal(usdAmountFromSuccessfulPayment(payment), 19);
  assert.equal(
    usdAmountFromSuccessfulPayment({ ...payment, total_amount: 7900 }),
    79
  );
  assert.equal(
    usdAmountFromSuccessfulPayment({ ...payment, total_amount: 1750 }),
    17.5
  );
});

test("rejects failed, non-USD, zero-value and setup payments", () => {
  const payment = {
    currency: "USD",
    is_multi_subscription: false,
    is_update_payment_method: false,
    status: "succeeded",
    total_amount: 1900,
  };
  assert.equal(
    usdAmountFromSuccessfulPayment({ ...payment, status: "failed" }),
    null
  );
  assert.equal(
    usdAmountFromSuccessfulPayment({ ...payment, currency: "EUR" }),
    null
  );
  assert.equal(
    usdAmountFromSuccessfulPayment({ ...payment, total_amount: 0 }),
    null
  );
  assert.equal(
    usdAmountFromSuccessfulPayment({
      ...payment,
      is_update_payment_method: true,
    }),
    null
  );
});

test("accepts only a successful payment tied to its original checkout session", () => {
  const payment = {
    checkout_session_id: "cks_123",
    payment_id: "pay_123",
  };
  assert.equal(
    isVerifiedInitialCheckoutPayment(payment, {
      id: "cks_123",
      payment_id: "pay_123",
      payment_status: "succeeded",
    }),
    true
  );
  assert.equal(
    isVerifiedInitialCheckoutPayment(payment, {
      id: "cks_123",
      payment_id: "pay_other",
      payment_status: "succeeded",
    }),
    false
  );
  assert.equal(
    isVerifiedInitialCheckoutPayment(
      { payment_id: "pay_123" },
      {
        id: "cks_123",
        payment_id: "pay_123",
        payment_status: "succeeded",
      }
    ),
    false
  );
});
