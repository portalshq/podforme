# PodForMe delivery and retention

Run a single persistent Node worker with the existing SQLite volume and a public HTTPS origin. Route
`/api/*`, `/listen/*` and `/stack/*` to this worker. Preserve raw webhook bodies and audio range requests.
Redact path tokens and referral query parameters in access logs. Disable email link rewriting for private links.

Set `LIFECYCLE_EMAILS=1` with `APP_ORIGIN`, `RESEND_API_KEY` and `RESEND_FROM` to enable the queue.
The mobile test launcher and Vercel functions disable it. A restart picks up pending jobs. The worker sleeps
until the next indexed deadline. The database retains job status and the provider receives a stable idempotency
key. Inspect failures with `SELECT kind,status,count(*) FROM mail_queue GROUP BY kind,status`.

- `PODFORME_FOUNDER` sets the nudge signature. `PUBLIC_REVIEW_URL` overrides the Trustpilot evaluation URL
  derived from the public host. Verify the destination before launch.
- The service template sets the live PodForMe account and annual price. Checkout verifies $120 USD
  per year up front, with a 14-day refund window. Use a separate annual price for sandbox testing.
  Existing monthly subscribers can switch via Stripe when their original price and the yearly price
  belong to the same product. Enable that change in the portal before offering it.
- For private testimonial replies, configure Resend inbound on `TESTIMONIAL_DOMAIN` and forward
  `email.received` to `/api/webhooks/resend`. Set `RESEND_WEBHOOK_SECRET` and allow attachment reads.
  Use a receiving domain that accepts the generated reply addresses. A signed reply from the delivery email
  with a valid short audio or video attachment unlocks 30 days of Saturday deep-dives. Recordings remain
  private. Obtain separate publication consent before using a recording in marketing. The reward is independent
  of public reviews.
- FFmpeg needs libx264, drawtext, an available font and MP3 support. FFprobe validates reply duration.
  `FFMPEG_PATH` and `FFPROBE_PATH` override executable paths. The preview uses the recorded introduction,
  and the audiogram uses the first 20 seconds of a Useful episode. The editorial prompt asks for a
  standalone opening insight.

## Timing and attribution

Explicit consent at preview submission enables follow-ups. A paid first episode triggers the welcome email
even without marketing consent. Payment stops draft reminders. The four-hour nudge checks for an episode
open or playback. Day 2–3 feedback proof requires a generated episode using the previous rating. Days 5–7
require two distinct Useful ratings or two episodes with at least 90% observed playback. Day 14 needs a
Useful episode. Day 21 uses actual playback time and an eligible single-use referral. Private podcast apps
do not report playback time to PodForMe, so the recap covers the web player only.

Feed links are read-only and require active access. Apple Podcasts and Overcast accept private feed URLs.
Spotify needs a separate subscription integration. Email scanners receive a confirmation page for actions
that change account state. Where a browser reports explicit user activation, a player link signs in directly.
Browser autoplay restrictions can still require a press on Play.

A listener must publish the card before a public URL works. Public links expire after 90 days.
Attribution uses the existing PodForMe event store and first-touch session source. The events
`custom.referral_arrived` and `custom.gift_redeemed` carry an opaque share hash, not the gift credential.
Set `PORTALS_TENANT_ID` and `PODFORME_SEGMENT_WRITE_KEY` for the dedicated PodForMe server source.
The referral outbox sends consented arrivals, gift redemptions and first paid conversions to Segment
with stable event IDs and the Portals application and tenant fields. Verify delivery in the source
debugger and the configured warehouse. A gift gives one
verified recipient 14 days with no card or automatic renewal.
