# Product Marketing Context

**Document version:** v1
**Last updated:** 2026-12-29

## Product Overview
**One-liner:** Your personal audio coach—custom daily briefings and mental models built around your exact goals in 5 minutes a day.
**What it does:** PodForMe builds a progressive "Curriculum of One" tailored to your skill goals, blind spots, and live monthly challenges. Each daily audio session combines primary-source research, steelmanned trade-offs, and one concrete same-day drill or prompt you can apply immediately.
**Product category:** Personal Audio Coach / Deliberate Skill & Career Mastery
**Product type:** Direct-to-professional consumer subscription (Web player + private RSS feed)
**Business model:** Annual-first subscription at **$10/mo** (`$120/yr`, saving `$60` / 4 months free) or **$15/mo** monthly, backed by a 14-day refund guarantee (no free trial).

## Target Audience
**Target professionals:** Founders, operators, product/engineering/business leaders, and ambitious professionals investing in measurable career and decision leverage.
**Primary use case:** Turning dead commute, morning prep, or walking time into deliberate daily skill reps and strategic decision-making briefings.
**Jobs to be done:**
- Get a daily edge in your industry without sorting through noisy feeds
- Master a high-value skill in 5–10 minutes a day through progressive practice
- Sharpen decision-making and mental models around live work trade-offs
- Accelerate career growth, build habits that stick, and turn transit time into deliberate practice

## Problems & Pain Points
**Core problem:** Generic podcasts and newsletters waste time on host banter, 101-level repetition, and unapplied ideas—and they compete at `$0` entertainment pricing while leaving listeners to figure out what applies to their actual blind spots.
**Why alternatives fall short:**
- Free podcasts (Spotify, Apple) optimize for broad entertainment, not your active skill bottlenecks or career decisions.
- Static courses and book summaries (Blinkist, cohorts) aren't progressive around your daily feedback or anchored to your live problem this month.
- 1-on-1 executive coaching ($200+/hr) delivers real accountability and tailored mental models, but doesn't fit daily micro-practice at `$10–$15/mo`.
**What it costs them:** Stalled skill progression, unaddressed blind spots in high-stakes decisions, and hours lost passively consuming content that never changes Monday-morning behavior.

## Competitive Landscape
**Direct:** Executive newsletters / audio briefings (Stratechery, FT, The Information) — one-to-many broadcasts that ignore your specific blind spots and offer no progressive drill.
**Secondary:** Summary & micro-learning apps (Blinkist, Shortform, Headway) — static book digests rather than primary-sourced coaching on your current decision.
**Indirect:** $0 podcasts and YouTube — entertainment-driven, uncurated, and zero structured continuity from day to day.

## Differentiation
**Key differentiators:**
- **Tailored to your blind spots:** Anchored to the listener's real monthly focus prompt and execution bottlenecks—not broad topic tags alone.
- **Progressive, not random:** Builds a 5-session Curriculum of One where every session advances yesterday's mental model and adapts via `Useful` / `Skip` feedback.
- **Actionable in 5 minutes:** Every session closes with one concrete **Apply today** prompt or drill plus clickable verified primary sources.

## Objections
| Objection | Response |
|-----------|----------|
| "I already listen to free podcasts." | Free podcasts optimize for entertainment, not your goals. PodForMe is a personal audio coach anchored to your blind spots, progressive day-to-day, and built to deliver one same-day action in 5 minutes. |
| "I don't have time for another course." | Sessions run 5–20 minutes on your existing morning walk or commute via private RSS or web player. |
| "How do I know it won't sound generic?" | Hear your personalized Session 1 preview—and inspect its primary-source citations and same-day drill—before you pay, backed by a 14-day refund guarantee. |

**Anti-persona:** Passive listeners looking purely for background entertainment, comedy, or unstructured pop-culture chatter.

## Brand Values
**1.** Sell who you become, never passive listening.
*Costs us:* Refusing leisure/entertainment goals (`Explore new interests`, `Be entertained and inspired`) even when they widen top-of-funnel clicks.

**2.** Every session must earn its keep the same day.
*Costs us:* Requiring every generated session to output a structured same-day `actionPrompt` and primary-source evidence rather than cheap filler scripts.

**3.** Honest pricing and zero fake scarcity.
*Costs us:* No fabricated countdown timers, inflated strike-through prices, or surprise trial conversions; Day-0 payment with a verified 14-day refund guarantee.

**Where each one is enforced:**
1. Six performance-driven `GOALS` and coaching `instructions` in `src/editorial.mjs` and `src/program.mjs`.
2. Required `actionPrompt` schema and `sources` verification in `src/program.mjs`, rendered as `Apply today` in `public/episodes.js` and `src/lifecycle.mjs`.
3. Server-verified Stripe pricing in `src/catalog.mjs` / `src/billing.mjs` and verified refund banner in `src/cancellation.mjs` / `public/confirmation.js`.

## Brand Voice
| Attribute | Means | Doesn't mean | Example line |
|-----------|-------|--------------|--------------|
| Outcome-led | Focused on capability, decisions, and daily leverage | Hype or hustle clichés | "Make 2027 the year you actually level up—5 minutes a day." |
| Crisp & coaching-grade | Direct, tactical, grounded in real mechanisms | Academic or generic self-help | "A bite-sized mental model chosen specifically to help you make better strategic decisions this week." |
| Concrete | Anchored to real scenes, blind spots, and same-day prompts | Vague inspiration | "Every session ends with one clear prompt or framework to apply that same day." |

**Terms we own:** Personal audio coach, Curriculum of One, coaching plan, daily session, syllabus, blind spots, Apply today.
**Never use (and why):** "Personal audio podcast" (anchors to `$0` Spotify/Apple media), "Start listening" (passive consumption CTA), "AI podcast generator" (sells commodity synthesis instead of personal coaching outcomes).

## Goals
**Business goal:** Convert high-intent professionals into retained daily coaching members at `$10/mo` (`$120/yr`) or `$15/mo` without discounting price—winning on 100X positioning, syllabus quality, and Day-7/30 habit retention.
**Conversion action:** Build custom coaching plan → preview Session 1 + same-day drill → start paid membership (`$120/yr` default or `$15/mo`).

## Learnings
| Date | Learning | Evidence | Applies to | Status |
|------|----------|----------|------------|--------|
| 2026-12-29 | Anchor PodForMe as a Personal Audio Coach / Curriculum of One rather than a personalized podcast while holding `$10/mo` annual / `$15/mo` monthly price constant. | Strategic repositioning directive | Landing, funnel, prompts, emails | active |

## Changelog
- v1 (2026-12-29) — Initial product marketing context capturing Personal Audio Coach / Curriculum of One positioning at existing `$10/mo ($120/yr)` & `$15/mo` pricing.
