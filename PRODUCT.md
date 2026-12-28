Upfront Payment + 14-Day Refund vs. Free Trial

Decision Record — Monetization Model: Day-0 Paid + 14-Day Refund Guarantee
Status: Active launch candidate (Annual $120/yr)

Why Upfront Payment + Guarantee (vs. 7-Day Free Trial):

Faster paid-ad payback cycle: Collecting $120 on Day 0 (net of a rolling refund buffer) funds YouTube/Google ad spend on Stripe's T+2 settlement rhythm instead of waiting 7 days for trials to convert.

Cleaner Smart Bidding signals on YouTube / Demand Gen: Google Ads' Maximize conversion value and Target ROAS strategies bid around real purchase value (requiring 50 Demand Gen conversions with value in 35 days, including 10 in the last 7 days, or 100 across Demand Gen campaigns in 35 days). Sending actual $120 purchase value immediately on Day 0 trains the algorithm on paying buyers instead of optimizing for $0 trial starts.

Higher buyer intent & endowment effect: Upfront payment filters out freebie hunters who never activate and shifts listener behavior from "let me test if I remember to cancel" to "I paid for this—let me tune it for my commute."

Zero trial-expiration shock: Eliminates surprise Day-7 billing complaints, reducing angry support tickets and bank disputes from users who forgot they started a trial.

Tighter AI compute margins: Paying customers activate faster than zero-commitment trialists, reducing wasted daily LLM/TTS generation across non-converting cohorts.

Known Trade-Offs & Guardrails:

Non-refundable card fees: Original Stripe processing fees are lost on every refund—monitor refund rate weekly.

Reserve risk: A spike in refunds or disputes can trigger a Stripe rolling reserve (commonly 10% held for 90 days). Acknowledge every refund request within 24 hours and process promptly so impatient buyers don't escalate to chargebacks.

Activation dependency: A guarantee only pays off if users reach their "aha moment" before Day 14. Track Episode 1–3 completion and Useful/Skip engagement inside Week 1.

## Cancellation confirmation and refund feedback

After a cancellation or refund is confirmed, show one of two banners: `Canceled — you won't be charged again.` or `Refund started — $120 returns to your card in 5–10 business days.` The refund amount must reflect Stripe’s verified refund.

Below the banner, offer one optional single-tap reason with no Submit button: `Not listening enough`, `Too generic or shallow`, `Wrong tone or voice`, `Missing topics I care about`, `Too expensive`, or `Just trying it out`. After the tap, replace the prompt with `Thanks — logged.` and offer an optional single-line note (`Want to add a quick note? (optional)`) with a quiet `Send` link.

Store `reason_code` alongside `plan`, `days_active`, `episodes_completed`, and `useful_skip_ratio`. If more than 10% of refunds select the same reason, treat it as a prompt or generation defect to fix immediately—not a pricing problem.

## On Annual Default + Savings
Two tactical rules so Annual default lifts revenue instead of tanking checkout:

Track ARPI (or revenue per checkout visitor), not raw conversion rate. Defaulting Annual almost always nudges raw checkout conversion down slightly while pushing revenue per visitor up significantly. Never revert to Monthly default just because conversion % dipped.

Lead with the monthly equivalent, pair with exact savings: Display $10/mo large, Billed $120 once per year underneath, and a green Save $60 (4 months free) pill. That preserves the Annual-default lift without dropping a cold $120 wall on mobile users. (Also show the Monthly card clearly right beside it—hiding Monthly creates resentment and chargebacks.)