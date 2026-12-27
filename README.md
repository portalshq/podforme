# PodForMe · New Year 2027

The canonical development directory on this Mac is `~/Projects/portals/podforme`. The private [tailnet app](https://bryantss-macbook-pro.tail8ab839.ts.net:8444/) forwards to the local Node server on port 5173.

## Run locally

Use Node.js 24, FFmpeg with the MP3 encoder, and FFprobe. Run `npm ci`, `npm run check`, `npm test` and `npm start`. The app reads process environment variables and an optional private `.env.local`. Use a persistent, private `DATA_DIR` and one server process.

For local development, run `npm run dev`. It starts the Node server with Vite middleware on the same port, serving `public/` and shared `src/` modules with hot module replacement alongside `/api/*`; changes to other `src/` files restart the Node process. `npm run build` creates the Vite client build in `dist/`.

## Deployment and daily delivery

The [Vercel review build](https://podforme.vercel.app) serves a static questionnaire and sample. The Node server handles `/api/*`, including checkout, sign-in, Stripe webhooks and private playback. SQLite stores accounts, orders, preferences, jobs, listening progress and delivery times. S3 can store the MP3s.

The Vercel build runs `vite build` to bundle the client into `dist/` and uses `vercel.json` to serve it and route API requests through `api/index.mjs` to the same Node handler. `vercel.json` excludes the local `data/` directory and dev-only Vite packages from the serverless function. The preview's temporary SQLite data can disappear on a cold start or when another instance handles a request. The preview disables billing and the in-process scheduler. A signed webhook can pass signature verification there, but fulfillment requires durable storage. Use a separate test signing secret for preview verification.

The first episode starts after verified payment. The server keeps one timer for the earliest due delivery. At that time it queues only due shows, checks paid access, and records the next local delivery time. A restart recovers missed work. The unique session and day constraint prevents duplicate episodes. Stripe events update subscriptions immediately, with periodic reconciliation for pending payments and upcoming expirations.

For the current backend, run `src/server.mjs` on a supervised Node host with a durable disk. The [service](deploy/podforme.service) and [HTTPS configuration](deploy/Caddyfile) support a single host. For a Vercel frontend with a separate worker, route `/api/*` to the Node host and set `APP_ORIGIN` to the public HTTPS site. Preserve the request host, cookies, raw webhook body and audio range headers. The Vercel review build currently needs the full frontend and that routing before launch.

A Vercel Functions-only deployment needs an external database and a durable job runner. The [function filesystem](https://vercel.com/docs/functions/runtimes) provides temporary scratch space. [Hobby cron](https://vercel.com/docs/cron-jobs/usage-and-pricing) runs at most once daily, so the in-process scheduler needs an independent worker for individual listening times.

The [sample show](https://bryantss-macbook-pro.tail8ab839.ts.net:8444/#sample) works independently of provider credentials. The first episode includes a 37.6-second narrated excerpt about Bristol’s Exchange clock. [Network Rail’s history of standard time](https://www.networkrail.co.uk/wp-content/uploads/2025/10/Timepiece-Designing-Modern-Time.pdf#page=32) describes the original clock.

## Provider configuration

From the Node host, run `node --env-file=/etc/podforme.env deploy/check-production.mjs` with the production environment. This checks the live PodForMe account and price, registered webhook events, speech tools, editorial configuration and Resend domain. The Resend key needs domain read access for that check. The S3 check writes, reads and deletes one sample in `podforme/private/healthcheck/`. It makes no charges or email deliveries. Confirm webhook signing separately with a signed Stripe delivery.

| Variable | Purpose |
| --- | --- |
| `OPENAI_API_KEY` | Server-side editorial research, writing and narration |
| `OPENAI_MODEL` | Optional model override. Defaults to `gpt-5.4-mini` |
| `EDITORIAL_PROVIDER` | Set to `vertex` for Gemini with Google Search. The default is OpenAI. |
| `VERTEX_MODEL` | Optional Vertex model override. Defaults to `gemini-3.8-flash`. |
| `GOOGLE_CLOUD_PROJECT` and `GOOGLE_CLOUD_TTS_VOICE` | Google project ID and speech voice, such as `en-US-Chirp3-HD-Charon`. |
| `OPENAI_VOICE_MODEL` | Optional voice model override. Defaults to `gpt-realtime-2.1-mini` |
| `AUDIO_S3_BUCKET` | Private bucket for generated previews and episodes. Setting it enables the Portalshq audio pipeline. |
| `AUDIO_S3_REGION` | Bucket region, with `AWS_REGION` as a fallback. |
| `AUDIO_S3_ENDPOINT` | Optional S3-compatible endpoint for path-style access. |
| `AUDIO_SPEECH_PROVIDER` | `google-cloud`, `elevenlabs`, or `openrouter`. |
| `STRIPE_ACCOUNT_ID` | Exact account ID for the selected mode |
| `STRIPE_PRICE_ID` | Recurring monthly USD price from that account |
| `STRIPE_SECRET_KEY` | Restricted server key for the selected account and mode |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for the webhook endpoint |
| `RESEND_API_KEY` and `RESEND_FROM` | Transactional sign-in codes and verified sender |
| `APP_ORIGIN` | HTTPS origin for checkout return URLs and secure cookies |

The npm release of `@portalshq/capability-audio` 0.1.0 handles the configured speech provider. Set `AUDIO_SPEECH_PROVIDER=google-cloud` for Google narration, or set the chosen provider's API key and voice ID with the `ELEVENLABS_` or `OPENROUTER_` prefix. Without a speech provider or bucket, the default is OpenAI voice. Without a bucket, MP3s stay in `DATA_DIR/media`.

For S3, use an AWS role or server-side `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and, for temporary credentials, `AWS_SESSION_TOKEN`. Grant GetObject, PutObject and DeleteObject under `podforme/private/` only.

## Google Cloud authentication

For local development, run `gcloud auth application-default login`. Google libraries automatically use the ADC file in `~/.config/gcloud/application_default_credentials.json`. On this Mac, the platform repo also has an ignored symlink at `~/Projects/portals/cloud/.env.google-adc.local.json`. To use that path explicitly, set `GOOGLE_APPLICATION_CREDENTIALS` to its absolute path.

For production, use a dedicated service account with access to Vertex AI and Cloud Text-to-Speech. On Google Cloud, attach it to the worker. On other hosts, use workload identity federation with a server-side ADC configuration file and set `GOOGLE_APPLICATION_CREDENTIALS` to its path. For Vercel, follow the [Vercel and Google Cloud OIDC setup](https://vercel.com/docs/oidc/gcp) to exchange a project-scoped token for short-lived credentials. Keep the personal ADC file on the development machine. See [Google's ADC guidance](https://cloud.google.com/docs/authentication/application-default-credentials).

The private mobile test launcher in `test/mobile.mjs` uses a separate data directory and a private invite. It substitutes billing and email delivery only. Use `npm start` for production.

The local configuration selects the [PodForMe sandbox product](https://dashboard.stripe.com/acct_1Ur4XFA7KAcWSOUt/test/products/prod_VsrLY3QMzv5VpB) at $9.99 USD monthly. Store the restricted API key and webhook signing secret in the deployment's secret store. For live billing, [activate the PodForMe account](https://dashboard.stripe.com/acct_1Ur5aPPGmsvjoFBC/account/onboarding), create the live price and set the live account, price, key and signing secret together. Configure the Stripe customer portal for payment updates and cancellation. Verify tax registrations before enabling Stripe Tax.

For local testing, use Stripe CLI webhook forwarding to `http://127.0.0.1:5173/api/webhooks/stripe`. A production webhook requires a public HTTPS endpoint that Stripe can reach. Subscribe to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated` and `customer.subscription.deleted`.

## How the app works

- `public/episodes.js` renders the 2-axis Goal × Presentation style sample switcher (with an animated preview swap), vertical listener reaction clips, goal-matched contextual reviews, and shared episode lists for the funnel and listener library. [DESIGN.md](DESIGN.md) defines the styling.
- `public/app.js` runs the 8-step conversion funnel: Step 1 Goal on landing (with stripped `/start?goal=...` paid-ad entry), Topics (dual-zone Continue), Quick Show Preview, Style & Feel (auto-advance + pre-fill from switcher), Listening Routine, Friction + optional name/show title + required 25+ char focus prompt, Email + optional SMS/WhatsApp alert accordion, 6–8s anticipation transition, and the Transparent Post-Email Activation Cart (region-matched currency, collapsible summary, 14-day refund banner, flat Annual/Monthly selector, and 3-card upgrade stack). Same-page CTA anchors (Hear a sample, Create/Resume my show) smooth-scroll to their sections.
- `src/program.mjs` expands the listener’s brief (including their verbatim focus prompt and optional name), researches with web search and validates the generated title, description, episode list and script. `src/narration.mjs` streams voice audio and encodes a private MP3.
- `src/jobs.mjs` resumes saved production stages and schedules daily episodes in the listener’s timezone. The browser detects the timezone automatically. Existing local template sessions can start a fresh show.
- `src/billing.mjs` verifies account, price, subscription and paid invoice. `src/login.mjs` verifies a one-time email code before granting library access.
- `npm run scorecard` reports operational totals and consented events. `npm test` exercises provider responses using isolated fixtures. Live provider validation requires configured credentials.

The [product specification](docs/New-Year-Product-Commercial-Spec.md) covers the private subscription flow.
