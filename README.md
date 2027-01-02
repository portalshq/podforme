# PodForMe · New Year 2027

The canonical development directory on this Mac is `~/Projects/portals/podforme`. The private [tailnet app](https://bryantss-macbook-pro.tail8ab839.ts.net:8444/) forwards to the local Node server on port 5173.

## Run locally

Use Node.js 24, FFmpeg with the MP3 encoder, and FFprobe. Run `npm ci`, `npm run check`, `npm test` and `npm start`. The app reads process environment variables and an optional private `.env.local`. Use a private `DATA_DIR` and one server process.

For local development, run `npm run dev`. It starts the Node server with Vite middleware on the same port, serving `public/` and shared `src/` modules with hot module replacement alongside `/api/*`; changes to other `src/` files restart the Node process. `npm run build` creates the Vite client build in `dist/`.

Editor debugging profiles live in `.vscode/launch.json`. Use **Debug server** for the standalone Node server, **Debug server with Vite middleware** for the integrated server launcher, or **Debug npm run dev** when breakpoints must run in the same process as the Vite plugin. **Attach to Node server** connects to a server started with `--inspect=127.0.0.1:9229`.

## Database storage

Local development defaults to SQLite at `DATA_DIR/podforme.sqlite` with `DATA_DIR` defaulting to `data/`.
For Turso, set these values in the server environment or private `.env.local` file.

```dotenv
TURSO_DATABASE_URL=libsql://your-database-your-org.turso.io
TURSO_AUTH_TOKEN=your-database-token
DATA_DIR=/var/lib/podforme
```

The server initializes the schema on startup and uses the same database for the scheduler, checkout,
sign-in and reporting. The libSQL client uses HTTPS by default. A `libsql://` URL in `DATA_DIR` also works
and uses `data/media` for local audio. With a separate `TURSO_DATABASE_URL`, local media stays under
`DATA_DIR/media`. S3 remains available for audio. A database switch starts with the target's own records.
Import the existing SQLite database into Turso before switching if you need existing accounts and jobs.

To test against an empty, disposable libSQL server on localhost, run
`TURSO_TEST_DATABASE_URL='libsql://127.0.0.1:8080?tls=0' node --test test/api.test.mjs test/database.test.mjs`.
The test creates records and uses mocked external providers.

## Deployment and daily delivery

The [Vercel review build](https://podforme.vercel.app) serves a static questionnaire and sample. The Node server handles `/api/*`, including checkout, sign-in, Stripe webhooks and private playback. SQLite stores accounts, orders, preferences, jobs, listening progress and delivery times. S3 can store the MP3s.

The Vercel build runs `vite build` to bundle the client into `dist/` and uses `vercel.json` to serve it and route API requests through `api/index.mjs` to the same Node handler. `vercel.json` excludes the local `data/` directory and dev-only Vite packages from the serverless function. Without a remote database URL, the preview's temporary SQLite data can disappear on a cold start or when another instance handles a request. The preview disables billing and the in-process scheduler. A signed webhook can pass signature verification there, but fulfillment requires durable storage. Use a separate test signing secret for preview verification.

The first episode starts after verified payment. The server keeps one timer for the earliest due delivery. At that time it queues only due shows, checks paid access, and records the next local delivery time. A restart recovers missed work. The unique session and day constraint prevents duplicate episodes. Stripe events update subscriptions immediately, with periodic reconciliation for pending payments and upcoming expirations.

For the current backend, run `src/server.mjs` on a supervised Node host with a durable disk. The [service](deploy/podforme.service) and [HTTPS configuration](deploy/Caddyfile) support a single host. For a Vercel frontend with a separate worker, route `/api/*` to the Node host and set `APP_ORIGIN` to the public HTTPS site. Preserve the request host, cookies, raw webhook body and audio range headers. The Vercel review build currently needs the full frontend and that routing before launch.

For a commercial Vercel deployment, enable [Vercel Schedules](https://vercel.com/docs/schedules/quickstart) for the team before deploying. Set `PODFORME_LAUNCH=1` in production with Turso, live Stripe prices and webhook signing secret, Resend and the generation providers configured. The private `api/launch.mjs` function runs every 15 minutes. It reconciles purchases, queues due episodes, drains lifecycle mail and processes referral rewards. Check the production logs for `PodForMe launch` and confirm checkout and mail are enabled with an empty failures list. The first delivery also attempts to send mail immediately. Audio uses S3 when configured or private chunks in Turso.

The launch report counts verified subscription invoices recorded since the ledger was installed. It subtracts pending and successful refunds checked during the first 30 days and reports the gap to $500 in cents. Run `npm run scorecard` against the app database to see the same totals. Check the Stripe balance before declaring the target reached. The [January sprint](docs/Launch-Sprint.md) tracks a separate seven-day window. The interview campaign starts at `/interviews.html?utm_source=founder_email` and preselects a five-minute product design show.

The [sample show](https://bryantss-macbook-pro.tail8ab839.ts.net:8444/#sample) works independently of provider credentials. The first episode includes a 37.6-second narrated excerpt about Bristol’s Exchange clock. [Network Rail’s history of standard time](https://www.networkrail.co.uk/wp-content/uploads/2025/10/Timepiece-Designing-Modern-Time.pdf#page=32) describes the original clock.

## Provider configuration

From the Node host, run `node --env-file=/etc/podforme.env deploy/check-production.mjs` with the production environment. This checks the live PodForMe account and price, registered webhook events, speech tools, editorial configuration and Resend domain. The Resend key needs domain read access for that check. The S3 check writes, reads and deletes one sample in `podforme/private/healthcheck/`. It makes no charges or email deliveries. Confirm webhook signing separately with a signed Stripe delivery.

| Variable | Purpose |
| --- | --- |
| `OPENAI_API_KEY` | Server-side editorial research, writing and narration |
| `OPENAI_MODEL` | Optional model override. Defaults to `gpt-5.4-mini` |
| `EDITORIAL_PROVIDER` | Set to `vertex` for Gemini with Google Search. The default is OpenAI. |
| `PODFORME_TASTE_MODEL` | Optional path to a local GGUF model for the taste test. Uses `llama-completion` on the server when OpenAI and Vertex are unconfigured. |
| `VERTEX_MODEL` | Optional Vertex model override. Defaults to `gemini-3.8-flash`. |
| `GOOGLE_CLOUD_PROJECT` and `GOOGLE_CLOUD_TTS_VOICE` | Google project ID and speech voice, such as `en-US-Chirp3-HD-Charon`. |
| `OPENAI_VOICE_MODEL` | Optional voice model override. Defaults to `gpt-realtime-2.1-mini` |
| `AUDIO_S3_BUCKET` | Private bucket for generated previews and episodes. Setting it enables the Portalshq audio pipeline. |
| `AUDIO_S3_REGION` | Bucket region, with `AWS_REGION` as a fallback. |
| `AUDIO_S3_ENDPOINT` | Optional S3-compatible endpoint for path-style access. |
| `AUDIO_SPEECH_PROVIDER` | `google-cloud`, `elevenlabs`, or `openrouter`. |
| `STRIPE_ACCOUNT_ID` | Exact account ID for the selected mode |
| `STRIPE_ANNUAL_PRICE_ID` | Recurring $120 USD annual price from that account |
| `STRIPE_SECRET_KEY` | Restricted server key for the selected account and mode |
| `STRIPE_PUBLISHABLE_KEY` | Publishable key for the same Stripe account and mode. Enables the embedded payment form and express wallets. |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for the webhook endpoint |
| `RESEND_API_KEY` and `RESEND_FROM` | Transactional sign-in codes and verified sender |
| `APP_ORIGIN` | HTTPS origin for checkout return URLs and secure cookies |

The npm release of `@portalshq/capability-audio` 0.1.0 handles the configured speech provider. Set `AUDIO_SPEECH_PROVIDER=google-cloud` for Google narration, or set the chosen provider's API key and voice ID with the `ELEVENLABS_` or `OPENROUTER_` prefix. Without a speech provider or bucket, the default is OpenAI voice. Without a bucket, MP3s stay in `DATA_DIR/media`.

For S3, use an AWS role or server-side `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and, for temporary credentials, `AWS_SESSION_TOKEN`. Grant GetObject, PutObject and DeleteObject under `podforme/private/` only.

## Google Cloud authentication

For local development, run `gcloud auth application-default login`. Google libraries automatically use the ADC file in `~/.config/gcloud/application_default_credentials.json`. On this Mac, the platform repo also has an ignored symlink at `~/Projects/portals/cloud/.env.google-adc.local.json`. To use that path explicitly, set `GOOGLE_APPLICATION_CREDENTIALS` to its absolute path.

For production, use a dedicated service account with access to Vertex AI and Cloud Text-to-Speech. On Google Cloud, attach it to the worker. On other hosts, use workload identity federation with a server-side ADC configuration file and set `GOOGLE_APPLICATION_CREDENTIALS` to its path. For Vercel, follow the [Vercel and Google Cloud OIDC setup](https://vercel.com/docs/oidc/gcp) to exchange a project-scoped token for short-lived credentials. Keep the personal ADC file on the development machine. See [Google's ADC guidance](https://cloud.google.com/docs/authentication/application-default-credentials).

The private mobile test launcher in `test/mobile.mjs` uses a separate data directory and a private invite. It substitutes billing and email delivery only. Use `npm start` for production.

The local configuration selects the [PodForMe sandbox product](https://dashboard.stripe.com/acct_1Ur4XFA7KAcWSOUt/test/products/prod_VsrLY3QMzv5VpB) with a legacy monthly price. Create a $120 annual sandbox price before testing checkout. Store the restricted API key and webhook signing secret in the deployment's secret store. For live billing, [activate the PodForMe account](https://dashboard.stripe.com/acct_1Ur7DxGS13eAip5j/account/onboarding), create the live price and set the live account, price, key and signing secret together. Configure the Stripe customer portal for payment updates and cancellation. Verify tax registrations before enabling Stripe Tax.

For local testing, use Stripe CLI webhook forwarding to `http://127.0.0.1:5173/api/webhooks/stripe`. A production webhook requires a public HTTPS endpoint that Stripe can reach. Subscribe to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated` and `customer.subscription.deleted`.

Set `STRIPE_PUBLISHABLE_KEY` in `.env.local` to the matching sandbox publishable key and restart the server to enable embedded checkout. Without it, checkout uses the hosted Stripe page. Enable Apple Pay, Google Pay and Link in Stripe payment settings and register the checkout domain for the relevant mode. Wallets appear only on eligible devices and browsers. Use the HTTPS development origin for wallet testing.

## How the app works

- `public/episodes.js` renders the 2-axis Goal × Presentation style sample switcher (with an animated preview swap), vertical listener reaction clips, goal-matched contextual reviews, and shared episode lists for the funnel and listener library. [DESIGN.md](DESIGN.md) defines the styling.
- `public/app.js` runs the 10-step conversion funnel. The listener picks a goal on the landing page or enters through `/start?goal=...`, chooses topics, previews the show, sets the style and routine, identifies obstacles and answers a focus question. The taste test comes next, followed by email and optional SMS or WhatsApp alerts, show generation and the activation cart. Same-page CTA anchors (Hear a sample, Create/Resume my show) smooth-scroll to their sections.
- `POST /api/taste-test` generates four episode concepts from the saved answers. The listener selects one to three. Back and reload restore the same options until the listener changes an answer used to generate them. The selected formats, titles and descriptions guide the preview and daily episodes. A local GGUF model supports this step during development. Full shows use the configured editorial and speech providers.
- `src/program.mjs` expands the listener’s brief (including their verbatim focus prompt and optional name), researches with web search and validates the generated title, description, episode list and script. `src/narration.mjs` streams voice audio and encodes a private MP3.
- `src/jobs.mjs` resumes saved production stages and schedules daily episodes in the listener’s timezone. The browser detects the timezone automatically. Existing local template sessions can start a fresh show.
- `src/billing.mjs` verifies account, price, subscription and paid invoice. `src/login.mjs` verifies a one-time email code before granting library access. Subscription cancellation uses Stripe’s customer portal and returns to `/subscription/confirmation`; the server refreshes the subscription and refund state before rendering, so the refund banner appears only for a Stripe-reported pending or succeeded USD refund.
- `public/confirmation.js` renders the cancellation banner, six one-tap reason chips, and the optional single-line note with its quiet Send action. `src/cancellation.mjs` stores one row per listener in `cancellation_feedback` with `reason_code`, `plan`, `days_active`, `episodes_completed`, and `useful_skip_ratio` (`useful / (useful + skip)`, or `0` with no reactions). Repeated taps update the reason without duplicating the record, and notes update the same row.
- `npm run scorecard` reports operational totals, consented events, and refund reason shares. Any reason representing more than 10% of refunds is listed in `generation_review_reasons` as a prompt/generation investigation rather than a pricing change. `npm test` runs the Node integration tests and Vitest suites; `npm run test:coverage` writes coverage to the ignored `.coverage/` directory. Live provider validation requires configured credentials.

The [product specification](docs/New-Year-Product-Commercial-Spec.md) covers the private subscription flow.

## RudderStack attribution

PodForMe uses `@portalshq/analytics` for the event registry, RudderStack sink, environment selection, property filtering and destination routing. The dependency is pinned to version 0.6.0 from the npm registry. Publish shared package releases from `cloud/packages/analytics` before updating the application dependency and lockfile.

Set these server-side environment variables in the PodForMe deployment.

- `RUDDERSTACK_DATA_PLANE_URL` is the HTTPS data plane URL for the RudderStack workspace.
- `RUDDERSTACK_PRODUCTION_WRITE_KEY` is the production HTTP source write key.
- `RUDDERSTACK_SERVER_WRITE_KEY` is the separate staging HTTP source write key.
- On non-Vercel production hosts, set `ANALYTICS_ENVIRONMENT=prod`. Vercel selects the key using `VERCEL_ENV`.

Use links such as `/start?goal=career&utm_source=linkedin&utm_medium=paid_social&utm_campaign=career_launch&utm_content=video_a&utm_term=leadership`.

Consented events include the five `utm_*` properties and RudderStack campaign context. Attribution is stored with the session so later funnel events retain the original campaign. The delivery queue retries temporary failures and the launch schedule drains pending events. The scorecard and launch reports query the app database for local summaries.

`src/analytics-events.mjs` registers the current client and server event names. Client observations use the first-party `/api/event` endpoint, where the server validates properties and assigns session identity and client provenance. Server events include verified billing and generation outcomes, sign-in results, checkout creation and confirmation results, billing portal access, cancellation feedback and private RSS requests. Feed requests measure access attempts rather than completed listens. Free-text cancellation notes, email addresses, scripts and private URL tokens are excluded from analytics payloads. Server operational events remain in the app database when analytics consent is disabled, and are excluded from external delivery.

Verify a new session in the RudderStack source event debugger. Check destination mappings separately if forwarding to GA4 or another destination. Historical events are not automatically replayed.
