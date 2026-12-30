const MAX_SIGNUP_FLOW_AGE_MS = 15 * 60 * 1000;
const CREATION_CLOCK_SKEW_MS = 5_000;

export const SIGNUP_INTENT_COOKIE_NAME = "mockagent_signup_intent_started_at";
export const SIGNUP_CONVERSION_COOKIE_NAME = "mockagent_signup_conversion_id";
export const PURCHASE_CONVERSION_COOKIE_NAME = "mockagent_purchase_conversion";

export function isNewSignupFromIntent(
  accountCreatedAt: string | null | undefined,
  intentStartedAt: string | null | undefined,
  now = Date.now()
): boolean {
  if (!accountCreatedAt || !intentStartedAt) return false;

  const createdAt = Date.parse(accountCreatedAt);
  const startedAt = Number(intentStartedAt);
  if (!Number.isFinite(createdAt) || !Number.isFinite(startedAt)) return false;

  return (
    startedAt <= now &&
    now - startedAt <= MAX_SIGNUP_FLOW_AGE_MS &&
    createdAt >= startedAt - CREATION_CLOCK_SKEW_MS &&
    createdAt <= now + CREATION_CLOCK_SKEW_MS
  );
}
