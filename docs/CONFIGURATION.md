# Configuration reference

The hosted production service is [mockagent.online](https://mockagent.online).
This page covers configuration for local development and separate
self-hosted deployments; those settings do not configure the hosted service.

Copy [`.env.example`](../.env.example) to `.env.local` for local development.
Use your deployment platform's secret manager in production. Never commit
`.env`, `.env.local`, provider credentials, or API keys.

## Application and database

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL used by the app. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase public/anonymous key used by the client. This is intentionally public, but must be protected by correct Supabase RLS policies. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase service role key. Never expose it to browser code. |
| `NEXT_PUBLIC_APP_URL` | Public base URL used when constructing tool gateway URLs. Use `http://localhost:3000` for the default local server and HTTPS in production. |

Apply [`schema.sql`](../schema.sql) to the Supabase database before using
database-backed features. Reapply additive updates when upgrading existing
development deployments. A successful build does not apply or validate a live
database migration.

## Google and GitHub sign-in

MockAgent uses Supabase Auth for Google and GitHub OAuth. Configure the
providers in the Supabase project; no Google client secret belongs in
`.env.local`.

To enable Google sign-in:

1. In Google Cloud Console, create or select a project and configure the OAuth
   consent screen. Create an OAuth client ID for a **Web application**.
2. In that client's **Authorized redirect URIs**, add the callback URL shown
   for Google in Supabase Auth provider settings. It has the form
   `https://<project-ref>.supabase.co/auth/v1/callback`.
3. In Supabase, open **Authentication → Providers → Google**, enable Google,
   and enter the Google client ID and client secret.
4. In Supabase **Authentication → URL Configuration**, set the Site URL to
   your app origin and add `<app-origin>/auth/callback` to the Redirect URLs.
   For local development, use `http://localhost:3000/auth/callback`; add the
   production callback URL too when deploying.
5. Set `NEXT_PUBLIC_APP_URL` to that same app origin, restart the app if you
   changed environment settings, and test **Continue with Google**.

The login page retains **Continue with GitHub**; configure its provider in
Supabase the same way if it is not already enabled. To make OAuth the only
sign-in method, disable the Email provider in Supabase Auth after confirming
no deployment still relies on email/password login.

## Reddit Ads conversion events

The site loads the Reddit Pixel once from the root layout. It sends `PageVisit`
only for the public landing and login pages; authenticated dashboard and
password-reset routes are excluded. The same browser-side tracker emits
`landing_page_view`, `cta_click`, and `sign_up_initiated` events to the existing
Google Tag Manager data layer.

`SignUp` and the `sign_up` data-layer event are sent only after the Supabase
OAuth callback verifies that the account was created during a signup-intent
flow. `Purchase` and the `purchase` data-layer event are sent only in live
payment mode after a signed Dodo `payment.succeeded` webhook and the Dodo API
confirm the transaction, its successful initial checkout session, and active
plan. Renewal and test-mode payments are not counted as new purchases. The
purchase value is derived from the verified USD total amount, not the checkout
return URL. No email, user ID, payment ID, or workspace ID is sent in analytics
events. Advanced matching is disabled because this application has no
consent-management flow.

The Dodo webhook stores a minimal verified conversion receipt in
`dodo_purchase_conversions`. Apply the updated [`schema.sql`](../schema.sql)
before deploying these changes, and enable the `payment.succeeded` webhook
event in Dodo. Since the Reddit Pixel is installed directly,
do not add a second Reddit Pixel base tag in Google Tag Manager. Configure GTM
custom-event triggers for `landing_page_view`, `cta_click`,
`sign_up_initiated`, `sign_up`, and `purchase` only if you need to route those
events to additional analytics tags.

To check delivery, open Reddit Ads **Events Manager** and use the Pixel's
**Test Events** view while visiting the public landing page and login page.
The Reddit Pixel Helper browser extension can also confirm the Pixel ID and
browser events. Test signup with a new OAuth account at
`/login?intent=signup`; a returning account should not produce `SignUp`.
Purchase tracking is intentionally restricted to verified live Dodo payments,
so Dodo test-mode checkouts will not produce `Purchase`. Do not treat a page
load or checkout redirect as proof of a purchase event. A real purchase check
requires an authorized live transaction and matching Dodo webhook/API records.

## Rate limiting and scheduled cleanup

| Variable | Purpose |
|---|---|
| `UPSTASH_REDIS_REST_URL` | Upstash Redis REST endpoint used for shared rate limiting. |
| `UPSTASH_REDIS_REST_TOKEN` | Server-side Upstash credential. |
| `CRON_SECRET` | Secret used to authorize the scheduled log-cleanup endpoint. Configure it to match the deployment's scheduled job. |

## AI model provider

Grok is preferred when `XAI_API_KEY` is configured. The xAI Responses API
powers AI-assisted features and the Agent Playground:

| Variable | Purpose |
|---|---|
| `XAI_API_KEY` | Server-side xAI credential. Keep it out of browser/client variables. |
| `XAI_MODEL` | xAI model identifier; defaults to `grok-4.7`. |
| `XAI_API_BASE_URL` | xAI API base URL; defaults to `https://api.x.ai/v1`. |

The first-party Meta Model API takes precedence when configured:

| Variable | Purpose |
|---|---|
| `MODEL_API_KEY` | Server-side credential for the Meta Model API. Its presence selects the first-party provider. |
| `META_MODEL` | Default Muse model; the example default is `muse-spark-1.3`. |
| `META_MODEL_API_BASE_URL` | Model API base URL; the example default is `https://api.meta.ai/v1`. |

If neither `MODEL_API_KEY` nor `XAI_API_KEY` is set, the compatible provider
variables can be used:

| Variable | Purpose |
|---|---|
| `SEMANTIC_JUDGE_BASE_URL` | Compatible chat-completions API base URL; `.env.example` uses Baseten. |
| `SEMANTIC_JUDGE_API_KEY` | Server-side provider credential. |
| `SEMANTIC_JUDGE_MODEL` | Model identifier available from the configured provider. |

For the Meta coverage demo, `GEMINI_API_KEY` enables Gemini as the preferred
fallback when the first-party Meta API returns HTTP 429. `GEMINI_MODEL` selects
the Gemini model and defaults to `gemini-3.8-flash`. If Gemini is not
configured, the demo falls back to the compatible provider above. These
Gemini variables do not change the provider used by other AI features.

Provider precedence is Grok, then the first-party Meta Model API, then Baseten.
The configured provider powers AI-assisted tool and regression drafts,
explanations, contract review, semantic evaluation, and Playground runs.
Requests send the relevant prompts, tool definitions, and run evidence to the
provider. Review generated content; do not include sensitive data without
approval.

The Meta coverage demo retries through Gemini first, or the compatible provider
if Gemini is not configured, when the first-party Meta API returns HTTP 429.
Other AI features continue using the selected primary provider.

## Dodo Payments

| Variable | Purpose |
|---|---|
| `DODO_PAYMENTS_API_KEY` | Server-side Dodo Payments API credential. |
| `DODO_PAYMENTS_WEBHOOK_KEY` | Webhook signature verification key. |
| `DODO_PAYMENTS_ENVIRONMENT` | `test_mode` or `live_mode`. |
| `DODO_PAYMENTS_SOLO_PRODUCT_ID` | Dodo product configured for the Solo plan. |
| `DODO_PAYMENTS_TEAM_PRODUCT_ID` | Dodo product configured for the Team plan. |

Billing is deployment-dependent. Configure the provider credentials, webhook,
environment, and product IDs before enabling checkout. `npm run check:config`
checks configuration presence and format; it does not verify a live payment
checkout or webhook.

## OpenTelemetry export

OpenTelemetry export is optional and disabled by default. When configured,
MockAgent sends OTLP/HTTP spans and metrics for mock tool calls, MCP requests,
and saved regression runs.

| Variable | Purpose |
|---|---|
| `OTEL_SERVICE_NAME` | Service name attached to exported telemetry. Defaults to `mockagent`. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Base OTLP/HTTP collector URL. MockAgent appends `/v1/traces` and `/v1/metrics`. |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | Optional explicit trace endpoint; overrides the derived trace URL. |
| `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` | Optional explicit metrics endpoint; overrides the derived metrics URL. |
| `OTEL_EXPORTER_OTLP_HEADERS` | Optional comma-separated OTLP headers. URL-encode values containing commas or special characters; configure credentials only in the server secret manager. |

Only event category, outcome, low-cardinality transport, duration, and service
name are exported. Prompts, tool names/IDs, arguments, responses, workspace and
user IDs, run IDs, and API keys are not included. Non-local collector
endpoints must use HTTPS. Exports have a one-second timeout and failures are
logged without failing the application request. See the
[self-hosting guide](./SELF_HOSTING.md) for operational details.

## Validation and related guides

```bash
npm run check:config
npm test
npm run lint
npm run build
```

The configuration check can fail when optional deployment capabilities such
as billing are incomplete. See [Run MockAgent locally](../RUN_LOCALLY.md) for
setup, and [Architecture](./ARCHITECTURE.md) for data and request flows.
