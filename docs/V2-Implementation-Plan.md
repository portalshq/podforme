# PodForMe — V2 product and implementation plan

**Date:** December 25, 2026  
**Decision:** Build on the existing personalized conversion funnel; launch a curated public-program marketplace as a secondary, integral surface.  
**Status:** Implementation specification, not a deployed release.  
**Product ID:** `podforme` (immutable across Portals services)

## 1. Executive decision

**PodForMe makes a daily audio show around what matters to you — and lets you discover remarkable shows shaped by other people's taste.**

Keep the PodForMe name for launch. It communicates the direct-response promise without asking someone to learn a new category. The discovery surface should be named **Discover**, not a second brand. Revisit naming only if public discovery becomes a dominant acquisition or revenue channel. No new domain or trademark clearance has been performed.

| The primary product | The secondary, compounding product |
|---|---|
| A private, daily show that adapts to one listener. | A curated catalog of public shows shaped by individuals and editors. |
| Paid recurring subscription for generation, tuning, and delivery. | Free discovery, playback, following, sharing and adapting a public show into your own private show. |
| Acquire users through a short, proof-driven diagnostic → real audio preview → offer. | Acquire users through shareable public episodes and taste-led program pages that route into the same funnel. |
| Personalization draws from private preferences, feedback and approved sources. | Public editorial settings and published episodes are separate, explicitly approved objects. |

**Brand promise:** Your interests. Your daily show.  
**Marketplace promise:** A world of shows shaped by people with extraordinary taste.  
**Core CTA:** Build my show.  
**Secondary CTA:** Explore shows.

Generation alone will become increasingly interchangeable. Durable differentiation is a trusted taste system, an accumulating history of relevant programming, editorial identities, a public catalog, and a distribution graph that connects the right listeners to authentic curators. This is a hypothesis, not proof of defensibility.

The commercial loop:

```text
Ad or a shared show → personal funnel → listen to a genuine sample → paid plan
                                    ↓
                         daily private show → feedback → better show
                                    ↓ voluntary, separate publication
                         public program → share / follow / adapt
                                    ↓
                             new listeners → personal funnel
```

## 2. Scope and commercial constraints

### 2.1 Launch audience and offer

Start with founders, builders and curious professionals who already spend time following technology, business, science and their own working interests. Their pain is not a shortage of content; it is selection, relevance, time and follow-through. Test enthusiasts and lifelong learners as a separate campaign, not a separate product.

- Initial paid offer: one personalized recurring show, adjustable duration and editorial preferences, actual daily delivery, source links, and feedback.
- Initial free offer: a real personalized preview plus curated public episodes. Free following is not a paid subscription.
- Test monthly pricing around $9.99, $14.99 or $19.99 only after measured cost and user interviews. Start with one actual plan, not three competing tiers. Consider an annual option after price and renewal evidence. If trialing, only use a genuine bounded trial with plain terms.
- Do not sell unlimited generation until unit economics demonstrate it is safe. Durations, number of shows, generation refreshes and sample quotas are entitlements. Make limitations visible before payment.
- Public publishing is explicit creation of a shared program, not a reason to grant unlimited extra production. For launch, allow curated/approved publishing and a bounded public cadence per creator, subject to budget and rights review.
- Do not require someone to publish or socialize to receive personal value. The core funnel must remain independently viable.

### 2.2 Launch definition

| Required at V2 launch | Deliberately deferred |
|---|---|
| Anonymous resumable quiz, proof, real personal preview, five editorial recommendations, branded sign-in, dependable checkout | Quiz builder framework, elaborate gamification, fabricated urgency or ratings |
| Private show, real audio and sources, scheduled daily generation, email link, mobile-friendly player, feedback | Native apps, RSS, offline downloads, cloned celebrity voices, live calls, long-form multi-host production |
| Curated Discover grid, program detail, public program playback, share links, follow, adapt into private show | Open self-serve creator marketplace at scale, payouts, revenue sharing, paid public programs, reviews/comments/social messaging |
| Explicit public program submission, preview, consent, review, publish/unpublish and report | Automatic publishing, public personal profiles, implicit transfer of private taste, creator analytics dashboards beyond basic stats |
| Dedicated Postgres + pgvector, scoped identity, billing, analytics, reliable workers, support | New generic funnel or jobs packages, custom distributed scheduling infrastructure, custom vector DB |

Launch with 4–8 real, editorially distinct seeded programs with multiple episodes and original covers. They can be Portals-curated and visibly labeled as such. Never invent individual creators, listeners, reviews, or usage numbers. Invite a small group of enthusiastic curators to extend the catalog. The staged marketplace must have value before public submissions scale.

## 3. Information architecture and navigation

| Route | Role | Access |
|---|---|---|
| `/` | Acquisition landing, value proposition, genuine sample, primary CTA | Public |
| `/start` and `/start/[step]` | Versioned diagnostic; back/resume and persistent progress | Anonymous session or signed-in |
| `/preview` | Tailored recommended programming; playable preview, offer | Session owner |
| `/offer`, `/checkout/return` | Product plan, price and payment confirmation | Offer public-to-session; payment authenticated |
| `/today` | Today's personalized episode, source list, listen, next delivery, tune | Own account / entitlement |
| `/discover` | Curated programs, browse subjects, selected search/filter | Public |
| `/program/[slug]` | Public program and approved episode list, play, follow, share, adapt | Public |
| `/program/[slug]/episode/[id]` | Stable public episode landing, audio preview/full playback per policy | Public |
| `/library` | Personal archive and followed public shows | Own account |
| `/shows/[id]/settings` | Edit preferences, delivery, schedule, archive, private visibility | Owner |
| `/publish/[id]` | Create a public editorial program, review/change public fields, consent | Owner; curated admission initially |
| `/studio/[publicId]` | Simple publications list, version history, publish status, withdraw | Public-program owner |
| `/account`, `/account/billing`, `/account/privacy` | Brand-specific account, subscription, consent/export/delete | Own account |
| `/admin` | Review submissions/reports, queue health, cost and support | Role-restricted internal |

**Navigation:** On logged-in mobile, bottom navigation: Today / Discover / Library. A persistent mini player above it appears only when audio is active; tapping opens the full player. Profile/settings via account avatar. Desktop: compact left navigation or top bar with those same destinations; use a stable content canvas. During acquisition keep the focused funnel layout and a minimal header/back/progress, not the full logged-in shell. Public program pages offer direct listening and a clear secondary personalized CTA, never funnel-block useful public content.

## 4. Conversion funnel: extend, do not replace

The original funnel audit compared Reface's visual proof and pace with Fluently's diagnostic depth and habit framing. Adopt the mechanisms — not their proprietary user interfaces, graphics or text. The personalized output is the real proof. The previous audit did not reach live checkout in either fresh session; no competitor conversion lift is implied.

### 4.1 Screen-by-screen specification

| Step | Copy and UX | Data / system behavior | Success criterion |
|---|---|---|---|
| 01 Landing | **Your interests. Your daily show.** Supporting: Get a daily audio show tailored to the things you care about, the way you like to listen. 3 editorial program covers and one genuinely playable sample. Build my show dominant; Explore shows a quiet link. | Persist first-touch acquisition, variant and public program referral (if any). Create anonymous funnel session on intentional start. | Clear promise within first viewport; first action usable without sign-in. |
| 02 Subjects | **What do you want to stay ahead on?** Multi-select 6–10 thoughtful subject choices, with precise custom topic option. | Store selected interests privately, optional custom statement. No raw text in analytics. | At least one interest; tap choices; continue or back. |
| 03 Goal | **What would make 15 minutes worth it?** Insight, stay informed, make better decisions, learn, get inspired, entertainment. | Map goal to an editorial objective. Optional priority. | Meaningful differentiation of episode structure. |
| 04 Taste | **What makes for a great show?** Source context, practical takeaways, big ideas, different viewpoints, concise analysis, no filler. Pair one short actual sample/topic comparison. | Record explicit format/style preference and chosen example. Do not assume choosing one means disliking all others. | Real signal that changes ranking and script plan. |
| 05 Evidence | **Here’s how your show comes together.** Show a relevant real sample/source excerpt, specific example of how a selected subject changes the episode. | Curate from genuine material; label sample, not a personalized generated result. | Proof builds credibility, and only appears when relevant. |
| 06 Listening | **Make it fit your day.** 5/10/15/20 minutes (availability based on measured costs), listen context, optional delivery time and timezone. | Save preferred duration, IANA timezone and local schedule. Make email consent distinct. | Fast default path; no undeployed scheduling promise. |
| 07 Create | **Putting your first show together.** Show actual stage status: selecting material, writing segment, producing audio. Let user return/resume. | One durable preview job for a versioned profile; actual backend transitions. Bound retries and offer clear retry/sample fallback labeled as not personal. | No pretend percentages. At least one personalized playable 45–90 second result. |
| 08 Results | **Your show is ready to hear.** Personalized show name and short promise, one unlocked genuine preview with play control, four suggested next editorial episodes with art, reason for each. | Server ranks five valid recommendations from the inputs; only the existing preview shows playable status. Others are labeled planned/ideas, not already generated. Optional change answers. | Actual audio starts fast; relevant reasons are visible; no invented fit percentages or blurred fictitious results. |
| 09 Offer | **Make this your daily show.** Show chosen timing, length, format, next topics, real plan value, what happens tomorrow. Clear payment today / renewal, tax if applicable, trial/end date if applicable, cancellation/refund terms. | Assign price from trusted server catalog; store offer and expiration if real. Branded auth before creating checkout. No unnecessary email capture ahead of proof. | User understands benefit and cost without scrolling through legal ambiguity. |
| 10 Checkout | Use tested hosted Stripe Checkout with PodForMe branding. Show chosen plan and return path; no duplicate payment action. | Create idempotent checkout attempt with verified customer/product, funnel attribution and server pricing. Apply trial only when eligible. Confirm entitlement asynchronously from verified provider state. | Recover from canceled/expired/slow payment; no processing access based solely on redirect. |
| 11 Activate | **Your show starts here.** Today player, first episode, source list and tune actions. Clear first delivery status and next date. Discover link after personal value. | Reuse preview content when extending; create durable first full-episode job. When not ready show accurate stage and send link when complete. | User actually listens; next delivery is scheduled; easy feedback. |

Use V2 default variant A (five required question screens, concise evidence screens, minimal friction), then variant B (seven or eight meaningful questions plus additional taste calibration). Keep proof/checkout truthful and identical offer where testing pacing. The table combines core steps and system screens; evidence should not become a redundant extra question. Optional questions may be skipped; previous answers survive.

### 4.2 Behavioral design and funnel states

- Treat each answer as an input to actual show construction. Reflect useful outputs back to the user as small editorial previews, not fake testimonials.
- Progress uses actual required steps; conditional branches cannot show contradictory percentages.
- Save drafts after every valid change, use opaque session cookie with CSRF protections, resume after reload, back or temporary network loss. On authentication, bind the current session to the verified user in a single transaction; do not merge with another user by email. Show repeat users how to keep or replace their existing preferences.
- Give anonymous preview a rate/cost limit, one idempotent preview per profile revision; editing input invalidates old output clearly instead of silently playing outdated preferences.
- Price and terms are server-resolved; discounts have real fixed, server-enforced deadlines. No restarting timers, fake scarcity or demographic targeting based on sensitive inferred attributes.
- Respect reduced motion, keyboard, screen reader, captions/transcript, visible focus, and accessibility of all controls.
- Use one clear next action per funnel screen. Back never resets answers. Handle network, validation, queued job, expired token, duplicate checkout, provider unavailable and successful payment with distinct readable states.

### 4.3 Marketplace-origin funnel

Public link → play public episode → **Make my version** → prefill approved topics/format (display the source program and allow change) → same questionnaire, proof, preview and offer. Preserve origin program/version and referral attribution; never silently copy private fields or access the original listener. No mandatory questionnaire merely to play the shared show.

## 5. The product after checkout

### 5.1 Today / recurring habit

Today shows an episode's cover, title, date, duration, play/resume, description, sources, and real reason for inclusion. Controls: play/pause, seek, ±15 seconds, speed, time remaining; native browser media session where supported. Provide transcript or readable outline and source links. Persistent listening progress is separate from actual active playback measurement.

At relevant listening milestones prompt unobtrusively: More like this / Less like this / Save for later / Not useful. Optional direct preference editing. Feedback affects future candidate selection and script format; user can inspect and reset preference rules. Show the next delivery date/time; Today gracefully handles pending, failed, paused, and no-episode days.

Daily email is useful even before native apps or RSS. It carries the product brand, title, listening length, and secure link. No daily email without the relevant setting/permission. The web player must be competent on iOS/Android desktop/mobile browsers; lock-screen continuation is best-effort until verified. Do not promise offline/background behavior that the tested platform cannot provide.

### 5.2 Discover: a magazine-like marketplace

Launch a carefully curated, visual browse surface, not an algorithmic feed or a text-heavy settings panel. At first, curate a compact high-quality catalog; add more rows only when genuinely supplied.

- **Featured:** a few selected public programs, editorially distinctive.
- **Explore:** a grid of shows by subjects or taste; search by public title/description/tags only.
- **Following:** in Library, sorted by new published episode with clear timestamps.
- **Programs:** cover, name, short description, curator attribution (may be PodForMe editorial or chosen public alias), cadence and typical duration based on actual program settings. Use actual follower counts only after integrity/threshold policy; no placeholder popularity.
- **Public program detail:** strong square cover, editorial description, creator attribution, chronological episodes, source/disclosure information, free Follow, Share, and Make my version. Each episode may be played directly. A public share link is human-readable, stable and attributable.
- **Follow:** adds the common show to the listener's Library and optionally opts into notifications. It does not generate an episode for each follower, charge a subscription, or automatically start emails.
- **Adapt:** copies only public editorial settings from a pinned public version into a new editable private draft; all public-derived settings are shown for approval. After questionnaire and purchase, episodes become specific to the new listener. Attribution is optional in private display, retained minimally for lineage/abuse and disclosed.

Concrete original seed direction (working titles, not existing cover assets):

| Program | Editorial theme | Artwork direction |
|---|---|---|
| The Builder's Brief | AI, startups and technical progress | Monochrome aerial city geometry, striking original editorial typography |
| Curious Earth | Science and unexplored natural phenomena | Deep-ocean blue, narrow beams around an abstract research vessel |
| The Long View | History, institutions and decisions over centuries | Dramatic weathered classical sculpture, warm gray/stone |
| A Different Angle | Design, culture and everyday observations | Teal collage with paper shapes and original architectural illustration |
| The Energy Ledger | Energy, industry and infrastructure | Industrial landscape with golden-hour geometry |
| Field Notes | Nature, travel, field discoveries and ecology | Natural light, tactile landscape photography |

Use original/generated or licensed assets. The supplied visual reference is a mood board, not a source of covers or logos. Generate square art without baked-in title lettering unless editorial treatment is intentionally designed. Keep cover title and metadata as accessible HTML.

### 5.3 Publishing experience: separate from private personalization

On Today or show settings, discreet action: **Create a public edition**. Do not show as a required step after checkout. Public programs represent a creator's chosen editorial program — not the contents of a private audio diary.

1. Enter public title, short description, aliases/attribution, approved topics, format, cadence and cover; present explicit inclusion fields from private preferences that the user may manually select and revise.
2. Build a new public editorial version; no private sources, profile ID exposed in URL, personal memory, private feedback, embeddings, history, private sources, or private personalization context is included.
3. Preview the public listing and independently generate an approved public episode from allowed sources. Check that it contains no private content; creator listens/reviews and confirms publication and rights.
4. Initial launch: submission for internal content/rights review before publishing. Provide explicit AI-generated disclosure, public-audience warning, public attribution choices, and moderation status.
5. Publish public rendition and public version atomically after approval. All followers receive the same approved edition. Subsequent editions use only that public specification and public-approved corpus; enforce quotas and review workflow until safe automation is validated.
6. Owner edits create a draft new version. Existing program remains on approved version until accepted. Owners can pause cadence, withdraw an episode or withdraw the program. Withdrawn programs disappear from discover, search, feeds, future playback links and generation schedules; public cache invalidation/short TTL and a tombstone handle old links. Already downloaded, copied or legitimately accessed material cannot be guaranteed erased; explain before publish.
7. Public reports, rights takedown workflow and administrative unpublish with audit trail. Do not disclose complainants to creators by default. Disable public generation on moderation lock.

**Publication privacy rule:** Neither public content nor public retrieval may join or access private profiles. Create distinct public IDs, records and assets. Public source selection and synthesis are run with isolated public-only input. Do not publish a preexisting personal episode with a visibility toggle; create a new approved public version instead.

## 6. Visual and interaction system

The supplied screenshot sets the aesthetic: near-black canvas, art-first square cover grid, rounded imagery, understated editorial type, calm spacing, no enclosing card chrome. Apply a consistent dark editorial system across onboarding, app and marketplace, but keep purchase and question steps highly focused. Do not copy another product's exact interface or artwork.

### 6.1 Proposed design tokens

| Token | Initial value / use |
|---|---|
| Canvas / raised surfaces | #08090B / #111318, secondary #181B20 |
| Primary / secondary text | #F5F5F4 / #A8ADB6; muted text no lower than tested WCAG contrast |
| Border | #2A2D35; only where a control needs separation |
| Accent | #6668F0 / lighter #A5A7FF focused links; test actual contrast for CTA text and surfaces; one accent family |
| Success / warning / error | Muted mint / amber / rose plus meaningful text and icons; never color alone |
| Type | Inter or system Sans fallback; regular 400, medium 500, semibold 600, bold 700 |
| Heading scale | desktop hero 48–56px, mobile 32–36px; screen title 28–32 / 24–28px; body 16px; labels 14px; metadata 13px with contrast |
| Covers | 1:1, original art, radius 12–16px, object-fit cover, stable aspect ratio |
| Spatial system | 4px increments; 16–24px mobile side margins, 12–16px grid gap, 24–40px desktop spacing |
| Controls | 44px minimum target; rounded 12px, full-width funnel CTA on small screens, clearly visible focus outline |
| Motion | 150–220ms transitions; no auto-playing audio, decorative motion off with reduced-motion preference |

### 6.2 Layout by surface

| Surface | Mobile | Desktop |
|---|---|---|
| Acquisition | Big promise, actual player, 2-column cover selection, focused CTA, quiet marketplace link | Split hero copy/sample vs original cover compositions; clear CTA; compact editorial proof beneath |
| Quiz | Max-width centered content, top back/progress, thumb-friendly chips/questions, sticky bottom Continue accounting for safe area | 440–520px answer column, optional relevant proof visual beside; same flow order |
| Results | Hero preview and player; two-column next-episode cover grid; a short sticky offer CTA | Preview feature with details; recommended covers in grid; no manufactured lock obscuring nonexistent media |
| Offer | Plan card, prominent total today, terms, CTA; no distracting marketplace nav | 480–560px focused offer with concise personalization summary, checkout action |
| Today | Large artwork, player, source row, feedback, next delivery; persistent mini player | Editorial feature, player controls, source/feedback sidebar as space allows |
| Discover | 2-column square grid at normal phone widths, 12–16px gaps; title below art, 1–2 lines description and cadence; 1 column only at tiny widths if needed | Responsive 3–4 columns, 960–1200px main content; cover-led grid, quiet filters |
| Program | Cover + public description, actions, episode rows; player remains accessible | Cover and details side-by-side; episode list and player; distinct follow vs paid personalization CTA |
| Publish | Clear multi-step review, public preview, exact inclusion choices and confirm | Preview listing side-by-side with editable public fields and consent; status panel |

Keep marketplace typography at 15–17px semibold titles and 13–14px secondary metadata, left aligned like an editorial catalog. Avoid generic glossy gradients, needless badges, dense text, placeholder statistics, oversized rounded cards around every thumbnail, or copied creator art.

Art direction deliverables: 6 original square cover masters and derived responsive sizes, CSS tokens, typography hierarchy, UI components (button, chip, player, cover, program card, status, dialog), and 8 responsive screen snapshots. Test 320, 375/390, 768, 1024 and 1440px widths, landscape, large type, no horizontal overflow, touch and reduced motion. Use responsive compressed derivatives; eagerly load above-the-fold cover art, lazy-load later covers; preserve image aspect ratio to prevent layout shifts.

## 7. Technical architecture and Portals reuse

Retain V1 as the owner-private first draft. Implement V2 in a separate branch/project; do not treat V1 as a production service. Shared-foundation draft exists locally (and as saved archive); the previous branch push was denied and packages have not been published. Integrate from reviewed source or accessible workspace versions, then publish through normal release workflow. Do not claim production capabilities from package existence alone.

Recommended topology: one TypeScript web application and one supervised application worker from the same repository, using an existing supported production web framework/runtime (retain the original app stack if practical; otherwise Next.js + Node is the proposed default). Deployment and provider selection remain environment-dependent. Use dedicated Neon Postgres for PodForMe, pgvector in that DB, private S3-compatible audio/cover storage, server-only model/speech providers, Stripe branded checkout, email transport, and analytics outbox. The web app handles page/API requests; expensive calls run in the worker. No browser-held provider secrets.

```text
Mobile / desktop browser ── PodForMe web / API
                           ├─ product-branded auth / verified canonical ID
                           ├─ Postgres: private/public state, pgvector, jobs, outbox
                           ├─ Stripe checkout and signed webhook inbox
                           └─ authorized playback URLs
                                   │
   Supervised worker ───────────────┼─ research / embedding / script / speech
                                   ├─ private or public-approved asset storage
                                   ├─ daily schedule + brand email delivery
                                   ├─ billing reconciliation
                                   └─ analytics outbox → Segment → warehouse
```

| Package | Use in this product | Specific integration work |
|---|---|---|
| `@portalshq/analytics` | Existing shared acquisition, experience and consumer event vocabulary; product-specific Segment source; central warehouse/dashboard | Use consumer browser/server registries; add discovery/publication event definitions where helpful; outbox and verified attribution. Configure destinations and consent. |
| `@portalshq/capability-identity` | Reuse verification/common opaque canonical identity. Avoid visibly unified customer brand. | Branded PodForMe login, From domains, templates, redirect allowlists, independent product membership and sessions. Gateway does not currently expose per-request branding; adapter or gateway extension is a launch prerequisite. |
| `@portalshq/personalization` (draft) | Shared profile modeling, feedback, ranking, pgvector retrieval, consent-bound transfer | Bind trusted ProductScope; deploy migrations; app owns provider embedding and private/public boundary. Generic reusable methods only, not PodForMe editorial rules. |
| [`@portalshq/capability-audio`](../../cloud/packages/capability-audio/README.md) | Shared production and delivery with Google Cloud, ElevenLabs or OpenRouter selected through server environment; private S3/R2 storage and optional FFmpeg narration/music mixes | Bind trusted `productPrefix = 'podforme'`; implement a durable product-scoped rendition repository and app-owned publish/playback policy. Use stable rendition IDs, private signed playback and independent public rendition copies. Podcast/show fade patterns are available; launch may remain speech-only. Package tests do not replace live provider cost/rights checks, bucket-privacy checks, or range/CORS/browser verification. |
| `@portalshq/platform-billing` (draft consumer extension) | First-party plans, recurring subscriptions, trials, cancellation, entitlement, payment failure, refund and revenue ledger | Canonical user → Stripe customer per account/mode; product-scoped membership and billing management, signed webhook inbox and authoritative reconciliation worker. No unrestricted multi-product customer portal. |
| `@portalshq/capability-email-notifications` | Transport for brand auth/delivery/receipts as supported | Product-specific sender, opt-ins, preferences; app owns scheduler, ledger, retry and unsubscribe rules. |
| `@portalshq/monetization` | Do not use for initial first-party subscriptions or marketplace payouts | Creator payouts deferred; reassess marketplace monetization after demand and rights evidence. |
| `@portalshq/funnel`, `@portalshq/jobs` | Do not build these packages now | App-local versioned funnel state/config and worker lease/retry using Postgres. Extract only if a second product demonstrates measurable reuse benefit. |

Every integration must bind trusted `source_product = 'podforme'` on the server, including consumer billing product metadata, app-owned job rows/idempotency keys, scoped preferences, logs, delivery and analytics context. Analytics native field is `appId` / warehouse `portals_app_id`. Use a verified canonical Portals user ID for allowed company-wide business customer counts, never email matching alone. App-level membership authorizes only this product. Do not pass client-selected product IDs to shared APIs.

Use a company-wide canonical identity only behind brand boundaries. Separate customer emails, settings, subscriptions and product data. Optional future taste transfer must be opt-in at the receiving/sending boundary, preview exact selected fields, persist consent grant and provenance, support revocation and removal. Do not transfer embeddings, transcripts, sensitive inferences or listening history implicitly. Reuse infrastructure, not customer data without permission.

## 8. Database specification — embeddings first-class

### 8.1 Core relational model

Use migrations and typed data access; keys are UUID/opaque IDs; UTC timestamps plus separate local timezone for delivery. All product-owned records scoped to podforme and appropriate owning subject. Define cascading retention and deletion rules explicitly; financial/legal retention separated. No client-direct DB credentials. Runtime roles least-privileged; service query authorization and database-enforced constraints/RLS as applicable. Public projections are allowlisted, not serialization of private models.

| Entity | Key fields / invariants |
|---|---|
| `product_memberships` | canonical verified user ID, product, role, status; unique (product,user); no raw shared login credentials |
| `funnel_sessions` | anonymous/session ID, verified user nullable, definition/version/variant, step, draft revision, first/last attribution, origin public version, timestamps/expiry; secure anonymous ownership |
| `listener_profiles`, `profile_revisions` | owner, revision, explicit interests, constraints, goals, taste and language; concurrency-safe version; never publicly serialized |
| `private_shows`, `private_show_versions` | owner, profile revision, editable editorial spec, schedule, active version; separate from public programs |
| `private_episodes` | owner/show/version, intended local date, script/rendition/audio metadata, status/cost; unique show + scheduled local date; separate unique initial/preview revision key |
| `public_programs` | independent public ID/slug, owner internal, approved public alias, status, active approved version, cover; slug unique; no private show/profile attributes |
| `public_program_versions` | program ID, version, public-only title/description/topics/format/cadence, creator approval and review; immutable after approval |
| `public_episodes` | public program/version, public editorial date, independent public script/audio/source state, approval, published/withdrawn status; one canonical approved edition served to everyone |
| `public_program_lineage` | new private show owner + approved public program/version copied, attribution token/consent; never includes private parent profile in public output |
| `content_sources`, `episode_sources` | provenance URI, date, retrieved date, citation title, rights/usage status, content digest, scope (private owner or approved public); source links in episode; enforce valid scope/rights before generation |
| `semantic_items` / shared personalization store | item reference, trusted product and private owner or explicit public corpus partition, model ID/version, dimensions, vector, metadata category, timestamps, retention; content/provenance kept in correct scope |
| `follows` | verified listener + public program; unique pair; notification opt-in separate |
| `playback_progress`, `listening_sessions`, `feedback` | owner or anonymous consented session, scoped episode ID, actual listened ms/milestones, idempotent feedback ID, kind, optional private notes; distinguish public/private by constrained type |
| `publish_requests`, `moderation_reports`, `moderation_actions` | public version/episode, owner approval, rights attestation, review state, reporter access restrictions, reason enum and private notes, admin audit |
| `generation_jobs` | product, scope, object ID, stage, idempotency key unique, attempt/fencing generation, lease expiry, retry time, result, provider request ID, terminal reason; enforce ownership |
| `delivery_preferences`, `delivery_ledger` | owner, timezone and local time, method/permission, scheduled date, sent/failed; unique show/date/channel, version |
| Consumer billing tables | canonical provider customer binding by account/mode, product membership/catalog, checkout attempts, subscription snapshot, entitlement, inbox, refund and immutable money movement ledger |
| `usage_ledger`, `event_outbox` | durable provider usage/cost facts and business events; dedup keys, source IDs, consent status, delivery attempts/dead-letter; finance/cost not dependent on marketing analytics |
| `consent_grants` / deletion requests | explicit transfer, categories, grant/revoke, provenance, expiration, deletion propagation status |

Keep preview jobs anonymous-scoped and TTL-bound until a verified owner claims them. Never expose a private job/audio URL to another anonymous session through guessing. Public data joins are only across approved public versions, episodes and explicitly public metadata. Owner identity is internal; public alias is intentionally published. Use an isolated public retrieval role/corpus with no access to private source tables. Index foreign keys, status, schedule, public published visibility and queue claims.

### 8.2 pgvector requirements

- Enable pgvector in Neon via a migration in a disposable branch first. Select one embedding provider/model/dimension only after integration test; pin dimension in the vector column, record model version on each item, reject wrong length, NaN, and invalid zero vectors for cosine search.
- Required retrieval: private profile-interest similarity, source/episode candidate ranking, duplicate/repeat avoidance, positive/negative feedback associations; public content similarity and discovery using only approved public corpus. Start with exact scoped similarity scans while corpus is small. Add matching filtered HNSW indexes after explain/analyze benchmarks; evaluate recall and query latency, preserve owner/product isolation regardless of index.
- Always filter by trusted product, scope, owner where private, active/public version, and matching embedding model before returning results. No global vector search that filters private content only after retrieval.
- Filter eligibility and sources by rules first; combine lexical/topic matching, semantic match, recency, novelty, source reliability, format and positive/negative preferences. Do not show uncalibrated similarity as a user-facing percentage.
- Store feedback as explicit rules + evidence, then apply bounded versioned updates. User may edit/delete preference or reset rules. Apply embeddings only to needed non-sensitive material; not a central cross-product identity store.
- Embedding migrations support backfill to new model side-by-side and switch only after evaluation. Keep raw eligible source content separate from embeddings; delete/revoke derived vectors, cached results, storage assets and imports when required. Audit public/private and cross-product retrieval tests.

## 9. Generation and scheduling

### 9.1 Job pipeline and personalization

Each generation uses a pinned profile/public spec version, entitlement/quotas and source policy. Generate a small preview or full episode through the same stage system with bounded budget. Avoid claiming breaking news without up-to-date retrieval; timestamp current sources. The MVP may use credible citations and narration rather than third-party embedded audio clips. Do not reproduce copyrighted clips without permission; don't impersonate public figures. Use licensed/disclosed synthesis provider voice and original/authorized music if any; launch can be speech-only.

```text
on quiz_complete:
  validate answers and scope; persist preference revision and job together
  enqueue once for session/revision; reserve preview budget
worker:
  claim due job with lease and fencing token
  load pinned PRIVATE profile or PUBLIC approved editorial version (never both)
  validate access, quota, schedule, model configuration
  collect eligible source candidates; retain provenance and permitted use
  embed/retrieve scoped candidates; rank against taste, goal, novelty and source quality
  select 5 real recommendation concepts with evidence and plain matching reasons
  write outline/script for selected episode; validate timing, facts/citations, privacy, rights
  synthesize stage chunks with stable rendition IDs; verify audio metadata and playback
  atomically commit ready rendition, usage, state, and event outbox
  release reservation/reconcile cost; schedule eligible delivery
  on retryable errors backoff; on terminal errors show truthful fallback or retry
on feedback:
  insert feedback once; update profile revision and standing rule when justified
  future private jobs read new revision; published program unaffected
```

Public programs generate only from approved public settings/corpus. Public edits create independently reviewed revisions; scheduled public episodes may be staged for consent/review initially. All public followers listen to the same approved episode; avoid rendering per follower.

Preview target 45–90 seconds. For the full show, target the selected duration realistically; avoid padding, complete segment endings, clear source attribution, and when requested a short actionable conclusion. Raw source claims are not automatically verified; use grounding validation and flag uncertainty. Provide fault state and no fabricated placeholder episode. Play actual preview first, and reuse eligible research/approved private script parts for first full episode to reduce cost while preserving quality.

### 9.2 Durable app-owned scheduling

- Store timezone as IANA name, preferred local hour/minute, and a canonical scheduled-local-date key. Compute UTC due times with DST rules; define behavior for missing/duplicated local time (shift forward to next valid time; generate once).
- Scheduler scans due rows and enqueues idempotently, not one timer per user. Schedule production early enough for stated delivery, measure real p50/p95 job latency before promising SLA.
- Use Postgres durable jobs with `FOR UPDATE SKIP LOCKED` claims, short leases, fencing tokens, heartbeats, bounded attempts/jitter, dead-letter state, and max concurrent jobs per provider/user and product budget. No long DB locks around vendor calls; stage IDs and create-only asset storage reduce duplication. Reconcile ambiguous timeouts before retrying billable provider calls.
- For initial episode create on confirmed entitlement; if not ready, show genuine progress and send ready link. Daily worker only creates jobs for active eligible users, with pause/cancel semantics. Cancel-at-period-end retains paid entitlement until authoritative expiry; stop future scheduled production after access ends.
- Notification worker uses delivery ledger, branded opt-in and unsubscribe, exact once logical notification key even though provider retries may occur; no fighting opt-out or confusing operational billing notices with marketing.
- Cost circuit breaker per user/day/product, separate preview/free public budgets. If too high, stop new optional generations gracefully; do not quietly shorten paid output. Alert operator, establish recovery and fulfillment/refund process.

## 10. Application API and state machines

All mutations require verified auth or scoped anonymous session as indicated; CSRF, rate limits, size limits, server validation, ownership checks, idempotency key, no free-form user-direct provider requests. Return typed status and error codes; avoid ambiguous success.

| Endpoint family | Contract |
|---|---|
| POST/PATCH `/api/funnel/sessions`, GET session | Create/resume, step answer and revision compare, claim after verified auth; server determines variant and origin |
| POST `/api/previews`, GET `/api/jobs/:id` | Scoped, rate-limited preview generation, durable status/result; idempotent by revision |
| GET/PATCH `/api/me/profile`, `/api/me/show` | Own preferences/settings, revision compare, scheduling, no cross-product data by default |
| GET `/api/me/episodes`, POST playback token | Authorize entitlement/owner, return short-lived asset link; public asset endpoint separate |
| POST `/api/listening`, `/api/feedback` | Validate ownership/visibility, dedup media milestones and feedback; actual measured listening |
| GET `/api/discover`, `/api/programs/:slug` | Approved public fields only, pagination, approved episode list; reject hidden/withdrawn records from cache |
| POST/DELETE `/api/programs/:id/follow` | Verified membership; idempotent create/delete, notifications separate |
| POST `/api/programs/:id/adapt` | Pin approved version; create anonymous/auth draft from allowlisted public fields after explicit confirmation; attribution stored |
| POST/PATCH `/api/publications`, POST submit/publish/withdraw/report | Owner new public edition, explicit approval, revisioned public content; internal reviewer authorization and audit for approval; public report rate-limited |
| POST `/api/checkout`; GET `/api/checkout/:id/status` | Catalog plan, authenticated product/customer, attribution; no browser prices or entitlement grants |
| POST `/api/webhooks/stripe` | Verify raw body signature; persist verified inbox event and promptly acknowledge; async reconciliation |
| POST cancellation/refund; GET billing | Scope to product memberships; confirmed provider-backed billing state, entitlement and receipt; no unrestricted other-product Stripe history |
| GET/PATCH privacy, request export/delete | Owner product data, consent grants only; process private+public retention and deletion requests, legal financial record exception |

State transitions:

- Funnel: new → answering → preferences_complete → preview_queued/running → preview_ready → offer → checkout_pending → paid_verified → activated. Invalid/retry states preserve data. A return redirect alone is not paid_verified.
- Job: queued → leased/running → retry_wait or ready/terminal_failed/cancelled. Fenced stale worker cannot commit. Retry only if stage not committed.
- Public program: draft → preview_ready → submitted → approved/published or changes_requested/rejected → paused/withdrawn. Approved revisions immutable; withdrawn visibility enforced server-side. Episode publication separate from program existence.
- Subscription: Stripe authoritative snapshots (incomplete, trialing, active, past_due, canceled, other supported statuses) → product entitlement policy. Cancellation requested and canceled differ. Revenue is immutable money movement, not status or UI event.

## 11. Billing and customer operations

Implement the consumer billing draft rather than legacy corporate email lookup. Verify identity and maintain persistent canonical user-to-Stripe binding per Stripe account/mode; multiple product subscriptions remain separately authorized and attributed. Use real brand styling and price/tax/currency facts. No broad billing portal exposing other product purchases.

Signed event handling: persist inbox; dedup provider event IDs; claim lease, fetch current provider objects beyond event timestamp, verify association against trusted attempt/catalog/customer/product, serialize snapshot reconciliation, commit state/entitlement/money movement/outbox transactionally. Provider API version is configured, invoice and charge event accounting deduplicated by immutable movement ID. Build retry and drift reconciliation. Only successful payments/refunds enter revenue ledger; invoice payment failure is operational status. Trial zero-amount invoice is not revenue. Handle late/duplicate/out-of-order events, checkout expiration, renewals, cancellation, past due, grace policy, external refunds, concurrent cancellations/refunds and webhook replay. Do not expose raw Stripe IDs or unrelated customer data in public endpoints.

Support account: pause delivery independently from paid plan, cancel easily, clear terms and refund request path, contact support, product-specific transactional notices. Product-level billing admin access restricted, audit changes, verify refund balances/race conditions. Never charge for free following. Marketplace creator royalties and paid public subscriptions are future experiments, require separate seller onboarding, rights, payout, tax and accounting validation.

## 12. Company-wide analytics and commercial intelligence

### 12.1 Attribution and canonical vocabulary

Use exact shared consumer registries in the foundation plus additions below. Every event has event ID/version, UTC occurrence, provenance (browser/server), immutable app ID, appropriate tenant context, an anonymous ID or verified canonical ID under authorized identity linking, and safe typed properties. Funnel events carry funnel_id, funnel_session_id, funnel_version, variant; capture first-touch/last-touch acquisition facts server-side (campaign/source/medium, share origin) under allowed data policy. Persist verified attribution into checkout and subscription business facts. Analytics cannot contain raw query text, private preference strings, transcript, source URLs with tokens, source text, emails, raw sensitive attributes or embeddings. Use IDs/enums, limited campaign values, redaction and registry validation. Do not send private/public content as analytics. Unknown or missing consent blocks optional behavioral forwarding; distinct necessary operational/financial state is kept locally with purpose/access/retention defined.

**Existing events to implement as registered** (prefix `custom.`):

| Domain | Browser (best effort) | Server (business outbox) |
|---|---|---|
| Funnel | funnel_viewed, funnel_started, funnel_step_viewed, funnel_step_completed, funnel_step_back, funnel_step_skipped, funnel_validation_failed, funnel_resume, funnel_completed, proof_viewed | profile_created, profile_updated, personalization_transfer_granted, personalization_transfer_revoked |
| Preview | preview_viewed, preview_played, preview_listening_milestone | preview_generation_started, preview_generation_completed |
| Offer | offer_viewed, funnel_checkout_started, checkout_abandoned | subscription_created, subscription_trial_started, subscription_trial_ended, subscription_renewed, subscription_cancel_requested, subscription_cancelled, subscription_payment_failed, subscription_payment_succeeded, subscription_refund_succeeded, subscription_entitlement_changed |
| Listening | audio_listening_milestone, audio_session_ended, feedback_prompt_viewed | episode_generation_started, episode_generation_completed, episode_delivered, episode_completed, feedback_submitted |
| Costs | — | generation_cost_recorded |

Reuse existing generic experience events for acquisition, CTA and authorization as documented; avoid duplicate schema for identical event semantics. Bind public program ID as show_id and public episode ID as episode_id for audio events, with scope resolvable from app-owned content dimension; use opaque IDs. Use typed supplemental event scope field only through shared registry versioning. Listening milestone is actual playback elapsed after pause/seek accounting; p25/p50/p75/p90/p100, s30; never infer listening from tab visibility, autoplay or a seek. Background telemetry limitations labeled.

**New marketplace events proposed** (register in shared analytics consumer catalog if generic; otherwise app-specific validated contracts that normalize to company schema):

| Event name (prefix custom.) | Authority / important typed properties |
|---|---|
| discover_viewed | browser; source_surface, filter_kind |
| program_impression | browser; public_program_id, position, surface, session ID; dedup at agreed threshold |
| program_viewed | browser; public_program_id, origin surface |
| public_episode_viewed | browser; public_program_id, public_episode_id |
| public_share_requested | browser; public_program_id, optional episode ID, share_surface |
| referral_arrived | browser / server landing fact; opaque share token, public program ID, eligible session; no personal metadata |
| program_followed / program_unfollowed | server; public_program_id, stable transition ID |
| program_adapt_started | browser; public_program_id, public_version_id, surface |
| program_adapted | server; public_program_id, public_version_id, new draft ID, attributed funnel session |
| publication_draft_created / publication_submitted | server; public_program_id, version ID, creator origin enum |
| publication_reviewed / publication_published | server; public_program_id, version ID, outcome enum |
| publication_withdrawn / public_episode_published / public_episode_withdrawn | server; public IDs, transition ID/outcome |
| public_content_reported | server; public ID, category enum (not report text) |
| public_notification_opt_in_changed | server; public_program_id, enabled |

Events only mark real committed facts where indicated. Business writes + outbox in same transaction; delivery independent and retriable at least once, stable event IDs, warehouse dedup by source ID/version, failure alerts/dead-letter. Browser events cannot create entitlements, revenue or publication counts. Extend shared warehouse dimension tables rather than add product-specific dashboards with inconsistent definitions. Validate actual mapping and consent; previous SQL is a draft template, not deployed.

### 12.2 Dashboard requirements

Company dashboards: filter by product, cohort, acquisition source/campaign, funnel variant/version, date, public vs private scope, and verified customer IDs only where appropriate. Product dashboard should answer the following in minutes.

| View | Metrics and denominator |
|---|---|
| Acquisition and funnel | Qualified unique landing sessions; start / eligible sessions; step view→completion / step viewed; preview ready/view rate / started; s30 preview listens / preview viewed; verified paid new subscribers / eligible sessions and / checkout started; payment/refund separately; original source vs public referral |
| Listening and habit | First full episode actual 30s / activated paid; paid activated listeners with supported playback on day 1/7/14/30 / same activated cohort; listening minutes, 90% completions, feedback submitted / eligible listener, repeat episodes; delivery success vs due |
| Marketplace | Public program impressions, detail views, actual starts and ≥30s listens; follow rate / program viewers; share-origin arrivals; adapted drafts / public viewers; published creators / eligible invited creators; approved programs; active follower retention; public→paid conversion / eligible referred landing sessions; public listening per rendered public episode |
| Billing | Active/trial/past_due/canceled product subscriptions, cancellation request vs effective churn, renewals, refunds, net collected by currency, realized MRR using stored recurring price/quantity/interval normalization; verified unique customers across products only for authorized business purpose |
| Profitability and ops | Generation cost by model/provider/stage/minute/episode/private vs public; preview cost per visitor and acquired paid user, variable delivery/storage/fees/support, contribution per acquired paid cohort, preview latency/p95, failure/retry/dead-letter, notification and billing reconciliation drift |

Operational event/error logs and cost records are separate from optional analytics. Reconcile financial ledger with Stripe and generation usage with provider invoices. Record data gaps and collection consent effects. Keep cross-product customer performance and experiment evidence, not implicit transfer of personal taste. Use company commercial experiment registry: hypothesis, customer, offer, distribution, metric, variant, owner, dates, sample size, result, commercial decision and relevant links; write findings back weekly.

## 13. Business model, growth and decision gates

**Primary commercial objective:** prove repeat, profitable paid personal listening before expanding marketplace features. A suggested first launch objective: reach 100 genuinely paid listeners with measurable repeat listening and early contribution sanity. This is a proposed operating target, not forecast.

The marketplace must create independent consumer value *and* distribution value. Start with programs curated for the same initial audience; creators should have reasons to share (public taste identity, audience building, recognition, eventual revenue if validated). Public listening is a useful feature even if a listener never pays. However, cap free costs, measure public-program-to-private conversion, and do not subsidize infinite user-generated shows on unproven virality. Curator attribution and shareable episode pages create a human reason to return.

**Contribution arithmetic:** for a paid cohort, net collected receipts (after refunds/taxes as accounted) minus payment fees, preview acquisition subsidy, private generation, public generation allocation, storage/delivery, variable support and other direct costs. Track CAC from actual campaign spend; no ungrounded LTV proxy. A single reusable public edition can serve many followers but streaming and generation still cost money. As a target experiment, if a $14.99 monthly plan net collected is $14 (hypothetical), a 60% contribution margin before fixed costs allows about $5.60 in total direct costs; with 30 daily episodes, the production cost envelope after other costs is smaller still. Measure actual costs before choosing cadence/duration/price. Avoid pretending a daily 20-minute show is viable without data.

### Weekly test schedule (illustrative)

| Experiment | Hypothesis | Success signal / action |
|---|---|---|
| Week 1: paid wedge & message | Founders/professionals respond to less irrelevant feed time | Qualified start and proof-play rates; interview users who play but don't buy; choose strongest offer |
| Week 2: short vs diagnostic funnel | More taste evidence improves belief or habit enough to justify added friction | Compare intent-to-treat by assigned variant; not only quiz completers; track paid and day 7 |
| Week 3: preview & real price | Actual custom audio justifies a monthly purchase | Paid conversion, refunds, gross margin, feedback; adjust offer not fake urgency |
| Week 4: share/discover pilot | People follow shows shaped by others and some want a personal version | Public starts, returning follows, external referral arrivals and paid adapt; seed with 4–8 live programs and real curators |

Track acquisition continuously; don't run expensive product expansion before the core evidence. Prespecify metrics and cohort windows. Example decision thresholds for a small launch, adjustable before data collection: ≥100 activated paid listeners for early retention read; ≥30% of eligible activated paid cohort listens on day 7 and measure day 30 once mature; aim ≥3% verified paid conversion on qualified targeted sessions as initial hypothesis; cohort contribution trending ≥60% before fixed costs, no hidden cost subsidies; among 20+ invited curators, validate voluntary publication, external meaningful plays and repeated follow/listening or adapt, not vanity impressions. Measure sample size and confidence; small cohorts produce directional evidence not proof. Split spend only when variants get enough exposure.

**Gate decisions:** scale paid acquisition only after proof engagement, billing reliability, early retention and cost all support it; iterate positioning if quiz starts but purchase weak; improve relevance/habit if purchase high but listening low; narrow or pause marketplace if public listens/adapts/creator behavior don't materialize; keep paid private product if independently valid. If economics remain unworkable at plausible pricing, change frequency/duration, offer or stop. No indefinite feature spending when commercial goals fail. Record every completed experiment in Portals commercial intelligence.

## 14. Implementation roadmap, ordered dependencies

Build one deployable slice at a time. The estimates below are sequencing, not promised calendar dates; a solo founder should avoid parallel feature sprawl.

| Milestone | Work packages | Exit criteria |
|---|---|---|
| M0 — preserve and baseline | Freeze V1, create V2 branch, read existing source and shared-foundation patch; verify versions, repo write access, release process, environment and provider availability; define live costs and product catalog; original artwork/style tokens | Separate dev/staging/prod config, migration/test plan, package integration strategy, rights/brand assumptions resolved, no V1 regression |
| M1 — conversion vertical slice | V2 design system, responsive acquisition quiz/resume, versioned drafts, actual preview pipeline with sources, five recommendation cards, branded auth, audio player, end-to-end funnel analytics | Anonymous session through actual preview on mobile/desktop, scoped persistence and honest failure paths; no mocked production demo |
| M2 — first paid habit | Shared billing consumer extension integration, signed Stripe webhook/reconciliation, subscriptions/entitlements, first full episode worker, daily scheduler, email, feedback/config, account support | Test-mode complete payment lifecycle; user can pay/listen/tune/receive next daily show; cost caps and real unit economics observed |
| M3 — marketplace vertical slice | 4–8 real public programs, original art, discover/detail/share/player, following/library, adapt into same funnel, independently approved public edition workflow, reports/unpublish; public-only generation and rights gates | Anonymous public listening, follow/adapt attribution, first approved user publication, no public access to private data; public budget and discovery analytics |
| M4 — hardening and instrumented launch | Security/privacy/a11y, retries/leases, public cache revocation, abuse limits, backups/restore, billing/warehouse reconcile, operational dashboard/runbook, real browser/provider integration, closed cohort then measured acquisition | Exit tests below pass; alerting/support owner, clear pricing, 4-week experiment register; production releases monitored |
| M5 — scale selectively | Based on retention, costs, marketplace following/sharing/adapt; test more audience segments or creator supply | Written scale/iterate/pause decision for each stream; only add paid creator programs, native apps/RSS, automated publication or generic packages with evidence |

Suggested engineering work orders (can be tickets): V2 branch + CI; database migrations/RLS; scoped identity adapter; analytics registry/outbox; design tokens + original covers; declarative funnel and attribution; preference integration; preview worker/providers; player and measurement; Stripe catalog/reconciliation; entitlements; private episode scheduler/delivery; feedback and account; public program/version schema with independent scope; discover and detail; follows/share/adapt; publication review/rights/unpublish; marketplace events+dashboard; production validation and commercial gate.

## 15. Production tests and release checklist

| Area | Must pass |
|---|---|
| Funnel | Every step forward/back/reload/resume, optional skip, validation, multiple tabs/optimistic revision conflict, preview expiry, auth claim, preserved referral attribution, fallback clearly labeled; variants stable |
| Auth and privacy | Product branding and mail templates actual; verified account mapping; another user cannot read or mutate drafts, episodes, storage or feedback; no email-based account merge; CSRF, rate limit, secret scan; export/deletion and consent revocation |
| DB / embeddings | Real migrations on disposable Neon branch, pgvector extension, wrong dimensions/zero vector, exact filtered retrieval and model version isolation, public corpus cannot retrieve private sources, cross-product owner guard, SQL concurrency/idempotence, DB backup and restore |
| Preview / episode | Real providers and source citations, correct duration range, scope isolation in prompt inputs, dedup concurrent jobs, retry/timeout/lease expiration, stale worker fencing, budget reservation/reconcile, audio validity/CORS/range/storage/signature expiration, fallback and recovery |
| Scheduling | DST skip/repeat, timezone edits, paused/canceled user, retry and due uniqueness, duplicate delivery protection, email preference/opt-out and sender domain, next episode actual time |
| Billing | Real Stripe test-mode signing, trial eligibility/expiry, failed/late/reordered/duplicate webhooks, retry/subscription renewal/cancel at period end, grace and refund, entitlement authorization; two products same canonical customer without exposing each other's invoices, currencies and revenue reconciliation |
| Marketplace | Public browse excludes drafts/withdrawn/rejected; public metadata and assets separate; approved edition only; follow idempotency; adapt copies allowlist/version and never owner profile; report/takedown; CDN invalidation/expiration; owner approval prior to publish; source/rights check, moderation and public budget |
| Audio UI | 320–1440px responsive, iOS Safari/Android Chrome/desktop browser actual playback, play/pause/seek/resume/speed, no autoplay, media-session support validated, actual active listening excluding seek, background caveats, transcript/source links, keyboard and screen reader |
| Analytics | Registry validation, safe props and consent, stable event IDs, browser vs server provenance, attribution to billing rows, duplicate delivery/warehouse dedup, no raw private data, actual business dashboard reconciliation |
| Reliability/security | Trusted input, SSRF-safe source retrieval (URL restrictions, timeouts), prompt injection isolation, public read rate limits, API abuse controls, least-privilege credentials, migration/release rollback, health checks, queue alerts, cost breaker, audit logging without private content, backup recovery |
| Commercial readiness | Actual plan price and terms; sample genuinely matches preferences; daily generation/delivery works before promise; real seeded content, clear AI disclosure, privacy and support contact, monitor cancellations/refunds/costs; no unsupported traction claims |

Go/no-go checklist for launch: typecheck/lint/unit/integration/E2E green; live staging rehearsal; no open severe access/billing/data-loss defects; actual rights-cleared seed audio and artwork; creator review and unpublish paths; privacy/terms and operational support; funding limits and alerts; verified production environment variables and rollback. Recheck consent, legal/financial policy and provider terms with responsible owner before public rollout.

## 16. Risks and explicit decisions

| Risk | Countermeasure |
|---|---|
| Foundation not production-installed | Earlier patch had source-level tests only; repo push denied. Gate M0 on reviewed integration, package checks, migration and provider tests. |
| Big AI products add generated audio | Develop taste, trusted relevance, habit and creator distribution; verify retention, don't market generation alone. Marketplace is an experiment, not guaranteed moat. |
| No quality public supply or demand | Seed distinct programs yourself, invite real creators, test follow/share/adapt; no fabricated audience or bulk low-quality auto-generated catalog. |
| AI output is generic/incorrect | Source-bound generation, diverse editorial spec, feedback and evaluation, citation checks, uncertainty and moderation. |
| Private data leaks to public | Separate public editorial object, independent generation and review, isolated corpus and authorization, access/caching tests; publishing is always voluntary. |
| Cost overruns | Actual provider usage, quota/budget caps, shared public editions, paid entitlements, unit economics and capacity testing. |
| Identity brand confusion | Common verified identity behind the scenes, PodForMe-branded auth/emails and product membership, no implicit profile transfer or generic billing portal. |

**Decisions made in this plan:** retain the name; choose editorial near-black visual language; make Discover free and personalization the paid offer; initially curate public publishing and rights review instead of open marketplace monetization; recommend TypeScript web + supervised worker, dedicated Neon and pgvector; use explicit public-program versions, and app-local funnel/scheduler; use pricing/test targets as hypotheses. None is an assertion of validated demand, cost, trademark availability, live package release, or a currently deployed V2.

### Source baseline

- Funnel-Comparison-and-PodForMe-V2-Plan.docx (saved 2026-12-24 ET; three-page comparison and original V2 plan). The original 10-stage experience and proof-driven conversion are retained and expanded here.
- PodForMe-Shared-Portals-Foundation.zip and the existing local foundation source, particularly docs/consumer-product-foundation.md, consumer analytics registry, and package-agent guidance. Draft contracts were reviewed, not deployed or verified against live providers in this planning turn.
- User-provided marketplace screenshot (December 25): dark square artwork grid, title and muted metadata. Used only as visual direction; no artwork or third-party branding to reproduce.
- User's preceding product, privacy, billing, package and company-wide commercial measurement decisions.

**Final build instruction:** ship the real personalized listening experience first, ship public discovery and controlled publishing as part of the same V2 launch, and measure the two loops separately. Protect the customer's private taste while allowing a distinct, intentionally public program to become a shared asset.
