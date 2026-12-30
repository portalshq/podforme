# PodForMe delivery and retention

## Runtime

Run the app's persistent Node server with the SQLite volume and a public HTTPS origin. The lifecycle,
referral and reward tasks run in that server process at startup. No separate worker process is required.
Route
`/api/*`, `/listen/*`, `/stack/*`, `/wall` and `/wall/*`, and `/c/*` to it. Preserve raw webhook bodies and audio range requests.
Redact path tokens and referral query parameters in access logs. Disable email link rewriting for private links.

Set `LIFECYCLE_EMAILS=1` with `APP_ORIGIN`, `RESEND_API_KEY` and `RESEND_FROM` to enable the lifecycle
queue and sharing. The production systemd service enables this setting. The Node server checks configuration on production
startup and resumes pending jobs after restart. The mobile test launcher disables these tasks.
The persistent server polls the queue at least once per minute. On Vercel, the private launch schedule
processes due tasks every 15 minutes when the production launch flag and Turso are configured.
Inspect `mail_queue`, `advocacy_rewards` and `advocacy_mail` for
pending or failed work. Provider failures are retried with backoff. Reward and email requests use stable
idempotency keys. Monitor the queues and reconcile Stripe balance transactions before manually retrying old
failures beyond the provider's idempotency retention period.

- `PODFORME_FOUNDER` sets the nudge signature. `PUBLIC_REVIEW_URL` overrides the Trustpilot evaluation URL
  derived from the public host. Verify the destination before launch.
- Configure the PodForMe Stripe account and monthly and annual prices. Checkout verifies $15/month or $120/year
  up front, with a 14-day refund window. Keep locked Stripe prices active for returning Founding Advocates.
  Monthly-to-annual changes require prices on the same product and the corresponding portal setting.
- Configure `FOUNDING_VOICE_ID` for the preview voice. Optionally set `FOUNDING_PORTALS_FORMAT` and
  `FOUNDING_PORTALS_FORMAT_INSTRUCTIONS` for the early-access editorial format. The default is Field notes.
  Founding Advocates can select these options in the player. They apply to future episodes.
- For private testimonial replies, configure Resend inbound on `TESTIMONIAL_DOMAIN` and forward
  `email.received` to `/api/webhooks/resend`. Set `RESEND_WEBHOOK_SECRET` and allow attachment reads.
  A signed reply from the delivery email with a valid short audio or video attachment unlocks 30 days of
  Saturday deep-dives. Recordings remain private. Obtain separate publication consent before marketing use.
  The reward is independent of public reviews.
- FFmpeg needs libx264, drawtext, an available font and MP3 support. FFprobe validates reply duration.
  `FFMPEG_PATH` and `FFPROBE_PATH` override executable paths.

## Timing and listening

Email follow-ups require explicit consent at email capture. The first reminder is due at one hour, the
teaser at 24 hours and the final reminder at 72 hours. Each uses the first selected topic and a private
resume link. Payment stops reminders. For optional SMS recovery, configure `TWILIO_ACCOUNT_SID`,
`TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID` and `TWILIO_MESSAGING_SERVICE_SID` with STOP handling.
The recipient must opt in separately and verify their number. If the preview
was never generated, the worker generates a researched teaser at the 24-hour deadline. The four-hour nudge
checks for an episode open or playback. Day 2–3 feedback proof requires a generated episode using the prior
rating. Days 5–7 review requests require two distinct Useful ratings or two episodes with at least 90% observed
playback. Day 14 requires a Useful episode. Day 21 uses actual web playback time and offers annual billing
when applicable. Private podcast apps do not report playback time to PodForMe.

Feed links are read-only and require active access. Apple Podcasts and Overcast accept private feed URLs.
Spotify needs a separate subscription integration. Email scanners receive confirmation pages for actions
that change account state. A player link can sign in directly when the browser reports explicit user
activation. Browser autoplay restrictions can still require a press on Play.

## Sharing and rewards

The player offers sharing after the first 24 hours and three completed episodes or two Useful ratings. The listener explicitly
creates a public 30-second clip from a Useful episode. The landing page identifies the sender when a name
was provided, plays the clip, and offers a 14-day custom show at the same renewal rates. The gift requires
email verification and has no automatic renewal. Gift recipients can subscribe at the standard rate.

A friend activates after completing two episodes or starting a verified paid subscription. Both accounts
receive a reward. Gift access extends by 30 days. Paid accounts receive a $15 Stripe customer balance credit
toward the next invoice. Both confirmation emails enter the queue when both rewards have been applied.
Three activated friends unlock the permanent rate snapshot and early-access preferences.

Each account can earn 12 free months in a rolling 365-day window. Both sides must qualify. The server
checks distinct email addresses and either a signed browser identifier bound to the verified account
or a Stripe card fingerprint. It stores only hashes of these identifiers. The two confirmations are
submitted together once both rewards are applied.

The public pricing page at `/pricing` offers prepaid 3-month and 12-month passes for $45 and $120.
Stripe Checkout uses a one-time payment. A verified paid webhook queues an email for the recipient.
The pass starts on activation and ends after the purchased number of calendar months. It has no
automatic renewal. Use the existing Checkout webhook events for synchronous and delayed payments.

A listener must publish the learning card before its public URL works. Card links expire after 90 days.
Clip sharing is separate from private feed access. Attribution uses the existing PodForMe event store and
first-touch session source. Set `PORTALS_TENANT_ID` and `PODFORME_SEGMENT_WRITE_KEY` for the dedicated
PodForMe server source. The referral outbox sends consented arrivals, gift redemptions and first paid
conversions and activations to Segment with stable event IDs and the Portals application and tenant fields. Verify delivery
in the source debugger and warehouse.
