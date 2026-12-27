# PodForMe — New Year 2027 product and conversion specification

**Date:** December 25, 2026  
**Product ID:** `podforme`  
**Active product:** private, personalized learning and entertainment channels  
**Current test price:** $9.99/month  
**Scope decision:** focus on personalized useful media channels; defer the public catalog and creator marketplace.

## 1. Where the copy and design came from

The copy and visual system are a synthesis of four inputs, not a reproduction of another product:

1. **The user’s current brief and screenshots.** The active campaign uses the requested New Year language and ideas: “Imagine how much you could learn in 2027,” “What would you like to accomplish in 2027?”, “What would you like to learn in 2027?”, “Everything you want to know. One daily show,” “A personal podcast that gets to know you and gets better every day,” and “Make 2027 extraordinary.” The screenshots established the medium-weight sans serif, focused questionnaire, persistent progress, individualized show identity, upcoming episode list and prominent offer. The revised theme uses near-black pages and dark navy primary cards.
2. **The earlier PodForMe V2 implementation plan and funnel comparison.** Those documents established the personalized audio preview before payment, honest proof instead of invented scores, profile-driven recommendations, source visibility, feedback-driven improvement, local session persistence, and the requirement to keep the private paid wedge independently valuable.
3. **The Reface and Fluently audits.** We borrowed high-level conversion mechanisms only: low-friction one-question interactions, immediate selection feedback, visual reward, credible personalization, useful evidence and a recurring habit. We did not copy their interfaces, artwork, claims, prices, testimonials or checkout behavior.
4. **The broader Portals product direction.** PodForMe is a consumer distribution wedge for the larger thesis: combine entertainment, intelligence, personal context and measurable outcomes. The durable product is the listener’s trusted editorial system, history of feedback and daily habit—not audio synthesis by itself.

No external page, competitor claim or customer result is presented as PodForMe evidence. Example episode titles in this build are clearly labeled illustrative. A sample show illustrates the product. Personalized shows require a completed research pass and generated narration.

## 2. Product direction

### Core promise

**Your interests. Your daily show.**

PodForMe turns a listener’s ambitions, interests, frustrations and taste into a daily audio channel. It is designed to help someone:

- learn and master skills;
- stay informed without sorting through endless feeds;
- advance professionally;
- explore subjects they keep postponing;
- make better decisions;
- enjoy distinctive, personalized stories and perspectives.

Do not sell it as an “AI podcast generator.” Audio is the delivery mechanism. The product is a personal editorial system that selects, explains and remembers what is useful to one listener.

### The product flywheel

```text
Acquire listeners
  advertising · direct outreach · creator referrals · shared sample clips
        ↓
Personalized conversion funnel
  ambition → outcome proof → profile → real preview → subscription
        ↓
Daily listening and personalization
  listen → feedback → better topic selection and format → tomorrow’s show
```

The first commercial proof is a repeat paid listening habit. Public distribution, creator supply and other extensions come later only if the private product proves useful and economically viable.

### Customer hypotheses

- Founders, builders and knowledge professionals who already spend time with feeds, podcasts, newsletters and research.
- Curious learners who want a repeatable path into a subject or skill.
- People making a real New Year learning or professional goal and looking for a routine that is more enjoyable than a course dashboard.

These are hypotheses. The funnel must produce evidence about who listens, returns and pays.

## 3. Funnel topology

### 1. Discover motivation

**Question:** “What would you like to accomplish in 2027?”

Choices: stay informed; advance professionally; learn and master a skill; explore new interests; make better decisions; be entertained and inspired.

### 2. Demonstrate the outcome

Show how the selected ambition could become a daily show. Pair the goal with a photographic cover and example episodes. The landing page’s See a sample action opens the full sample show with five episode titles and a 37.6-second recording.

### 3. Build the interest profile

**Question:** “What would you like to learn in 2027?”

The implementation contains 50+ topics in a page-length grid with a single search field. The document handles scrolling. It includes artificial intelligence, machine learning, robotics, future of work, software engineering, cybersecurity, data science, product design, entrepreneurship, startups, venture capital, marketing, sales, leadership, management, negotiation, personal finance, investing, economics, markets, real estate, science, physics, biology, medicine, space, climate, psychology, history, philosophy, politics, geopolitics, sociology, education, languages, writing, public speaking, design, art, film, music, books, games and interactive entertainment, media, photography, architecture, travel, health, fitness, food, nature, sports, relationships, creativity, career growth, learning how to learn, critical thinking, energy, manufacturing, law, religion, future of civilization.

Select up to eight topics. Search by name, category or description.

### 4. Identify frustrations

**Question:** “What makes learning harder right now?”

**Supporting copy:** “This helps PodForMe produce the best content for you. Choose up to four.”

Choices: too much information; not enough time; repetitive content; difficulty discovering worthwhile material; shallow explanations; inconsistency; uncertainty about what to prioritize; difficulty applying what is learned; wanting a more worthwhile way to unwind.

Ask about a listener’s current learning habits before introducing the solution. This gives first-time visitors a question they can answer from experience. Show a specific example of how the listener’s interests fit into a ten-minute program, then ask them to choose their own pace.

### 5. Present the solution

**Copy:** “Everything you want to know. One daily show.”  
**Supporting copy:** “A personal podcast that gets to know you and gets better every day.”

Explain the mechanism: one editorial channel reduces search and sorting, follows a listener’s ambition, fits a real routine and improves through feedback. Do not promise unlimited content or live automation before those capabilities are operational.

### 6. Calibrate taste

Capture:

- depth: focused briefing, balanced explanation or deep exploration;
- presentation: clear and concise, story-driven, analytical or conversational;
- practical applicability: ideas first, balanced mix or practical application;
- episode length: 5, 10, 15 or 20 minutes;
- listening routine and preferred time.

### 7. Test preferences

**Question:** “Which episode would you actually listen to?”

Present competing concepts and allow one to three selections. This distinguishes aspirational interest from a format the listener will return to.

### 8. Generate the show

Enhance the prompt using the listener’s answers, then research, write and narrate the program. The interface shows each stage for at least one second and waits for the corresponding job to finish.

The listener can revise answers through step 7. Creating the show at step 8 saves the final profile and preview in one transaction. The preview locks the answers for this session, including during a failed generation. Retry the same preview ID from the last completed stage.

Refresh, browser Back, the home link and a new visit with the same session cookie return the listener to the saved stage. The cookie lasts 30 days. Once ready, the show opens at results, checkout or activation according to the latest recorded stage.

### 9. Reveal personalized results

Show the name, cover, description, duration and first five episodes. The first episode has a playable preview. Keep research citations and the script in the private production record.

### 10. Checkout

**Offer:** **$9.99/month**.  
**Terms:** monthly billing; cancel anytime; no annual commitment; taxes may apply; refunds follow the production billing policy.

Use hosted Stripe Checkout with the server-verified monthly price. Confirm payment and entitlement through Stripe. Send a one-time sign-in code to the checkout email. Stripe’s customer portal handles subscription changes.

### 11. Immediate activation

Open the subscriber’s private library. Start the full episode job on verified payment. Display the preview during production and retain listening position, saved episodes and feedback for future programming.

## 4. Visual design system

### Design language

The [design system](../DESIGN.md) defines both text roles, the campaign layout, choice controls, artwork, motion and responsive behavior.

### Tokens

Keep one blue accent for actions, selection and progress. Use 14px body text, 12px card padding and a compact episode list. The desktop topic catalog uses five columns from 1080px, four from 850px and three from 620px. Phones use two.

### Layout rules

- Mobile-first focused questionnaire with a narrow centered content column.
- Persistent top progress indicator with the current step, proportional fill and rounded percentage.
- One clear primary action per screen.
- The searchable topic grid expands with the document.
- Desktop landing expands into a two-column editorial hero while the questionnaire remains focused.
- Checkout uses one primary offer, a prominent preview context and minimal competing navigation.
- Omit decorative labels, numbering, ratings, social proof and countdowns. State renewal terms clearly.
- No arrows in button labels; use plain action labels and accessible focus states.

## 5. Acquisition and commercial system

### New Year campaign angles

1. **Learning:** “Imagine how much you could learn in 2027.”
2. **Ambition:** “What would you like to accomplish in 2027?”
3. **Personal channel:** “Your own daily show, built around your interests and ambitions.”
4. **Time:** “Make the time you already have count.”
5. **Outcome:** “Everything you want to know. One daily show.”

Campaigns should test founders/knowledge workers and curious learners separately. Use bounded `utm_source`, `utm_medium` and `utm_campaign` values. Never put email addresses, customer names or raw private interests into URLs.

### Price and economics

Start with a single $9.99/month price test. Measure alongside:

- preview generation cost;
- audio production and storage cost;
- delivery and provider fees;
- customer acquisition cost;
- verified paid conversion;
- refunds and cancellations;
- first episode completion;
- day 7, day 14 and day 30 repeat listening;
- contribution margin by cohort and source.

Do not offer unlimited generation until actual costs support it. Change cadence, duration, format or price based on evidence. Count paid invoices as revenue.

### Weekly operating cadence

| Day | Operating action |
|---|---|
| Monday | Review funnel, listening and cost performance; choose one experiment and qualify the target customer. |
| Tuesday | Run acquisition, outbound and customer conversations. |
| Wednesday | Follow up, run demos, listen with prospects and deliver proposals only when fulfillment is real. |
| Thursday | Fix the largest observed conversion or retention constraint while maintaining acquisition. |
| Friday | Document what generated revenue, where prospects dropped, what was learned, the largest constraint and next week’s change. |

Maintain measurable acquisition activity throughout the week. No feature receives indefinite resources without a commercial decision gate.

## 6. Analytics contracts

### Company-wide event vocabulary

| Phase | Events |
|---|---|
| Acquisition | `page_viewed`, `cta_activated` |
| Questionnaire | `funnel_started`, `funnel_step_completed`, `funnel_completed` |
| Personalization | `preview_generation_started`, `preview_generation_completed` |
| Evaluation | `preview_viewed`, `media_started`, `media_engaged` |
| Monetization | `checkout_started`, `subscription_created`, `payment_succeeded` |
| Consumption | `media_progress`, `media_ended`, `episode_completed` |
| Retention | `feedback_submitted`, `subscription_renewed`, `subscription_cancelled` |

Behavioral events require consent. Record subscription creation, payments, renewals and cancellations only from verified Stripe state. Exclude email addresses and private episode text from analytics.

The tracker measures actual playback progress, not tab visibility. Production must extend it to account for background and lock-screen playback where the browser/media session makes that measurable. Label unsupported contexts and avoid claiming listening from autoplay, a visible tab or a seek alone.

### Durable consumer subscription events

The existing consumer connector reads monetization and interaction outboxes; it does not automatically ingest arbitrary PodForMe subscription or generation events. Production requires a dedicated `podforme` outbox adapter or supervised worker. It must:

- write business facts and outbox rows in one transaction;
- keep event IDs stable and deduplicated;
- reconcile Stripe objects authoritatively after signed webhooks;
- attach `source_product = 'podforme'` server-side;
- keep subscription, refund and entitlement events separate from browser observations.

Browser observations can show that a person clicked “start checkout.” They cannot establish that someone paid.

## 7. Production boundaries

The app uses a single Node process with persistent SQLite jobs and private local audio. It integrates OpenAI for editorial planning, research and narration, Stripe for subscription checkout and Resend for sign-in. Deployment requires the configured provider credentials and an HTTPS origin.

Keep Portals infrastructure shared where it reduces operational work, but keep PodForMe’s brand, editorial rules, subscriptions, consent and customer data boundaries explicit. Do not import the public catalog or creator marketplace into the active launch path.

## 8. Commercial decision gates

Scale acquisition only after:

- the preview is actually listened to;
- the offer is understood;
- paid activation works with authoritative billing;
- first-episode fulfillment works;
- day 7 behavior is measurable;
- direct costs and refunds are known.

Suggested early hypotheses, not achieved results: 100 activated paid listeners, at least 3% verified paid conversion from qualified sessions, at least 30% day-7 listening among activated paid users and contribution trending toward 60% before fixed costs. Small samples are directional.

Record every experiment with customer, offer, distribution hypothesis, variant, sample, spend, result and commercial decision. Preserve the findings in company-wide commercial intelligence.

## 9. Decisions made in this revision

- Recenter the funnel on learning, mastery, professional growth and distinctive personalized entertainment.
- Use the New Year copy and dark navy editorial direction supplied by the user.
- Expand the interest profile to 50+ topics with a searchable scrollable grid.
- Add motivation, outcome proof, frustration discovery, solution explanation, taste test and activation states.
- Test $9.99/month first.
- Keep the public marketplace out of the active product scope.
- Keep payment and subscription events server-authoritative.
- Preserve the local prototype boundary until real billing and delivery are integrated.
