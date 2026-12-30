# PodForMe launch sprint

Prepare December 30–31. Run January 1–7, 2027 in New York time with zero ad spend. The device automation checks the launch each morning and adds new drafts to the private local queue in `docs/launch-queue.md`. Keep the device online. Record approvals, sends, replies and opt-outs in that queue. Stop after the January 7 report.

## Launch checks

1. Check `https://podforme.com/api/session` for `offer.available` and `followups`. Both must be true. Verify the live account, annual and monthly prices, signed Stripe endpoint, production launch flag and scheduled job. Check for a successful `PodForMe launch` log with no failures. Keep paid outreach on hold while checkout is disabled.
2. Open each proposed link as a visitor. Check audio playback within five seconds, sources, the correct topic on the start button and preserved attribution. Use the public production host for outreach. Check the signup path and annual default without placing an order.
3. Run `npm run scorecard` with the verified production database connection. Use the `sprint` object. If access is unavailable, report unknown revenue and retention. Local test data has no bearing on the target.

## Audiences and samples

Focus on professionals who already spend 20–45 minutes walking, exercising or commuting and want to make progress on a Q1 goal. Look for a specific problem in a recent public post or a warm conversation. Keep each message personal and editable.

| Audience | Practice | Sample |
| --- | --- | --- |
| Product builders | Find out why onboarding stalled | [Customer interviews](/interviews.html?utm_campaign=interviews) |
| Sales professionals | Find the person who can approve the deal | [Discovery calls](/interviews.html?utm_campaign=discovery) |
| Managers | Get a decision before the next meeting | [Team decisions](/interviews.html?utm_campaign=decisions) |

These are original five-minute demonstrations. For a bespoke episode, verify two or three public pieces the recipient shared and write a new script addressing the specific question. Use the matching sample only when the topic fits and describe it accurately. Preserve source credit. For public clips, confirm the listener's publication choice and author identity before preparing a thank-you. Never share a private feed, email link or account URL.

Use `utm_source=cold_dm` for first-time contacts, `warm` for existing relationships, `portals` for known operators, `newsletter` for collaborations, `community` for requested links, `creator` for new author contacts and `show_hn` for Show HN. Keep the original campaign on the button.

## Daily work

- Prepare four bespoke messages daily for 28 across the week. The opening asks for pacing feedback. Follow up with pricing only after interest.
- Prepare three warm messages on January 1–4 and two on January 5–7 for 18 total. Offer a live setup session.
- Prepare two newsletter pitches on January 1–3 and one on January 4–7 for ten total. Verify the 5,000–15,000 reader range. Offer an original audio companion to a recent essay and ask for one line in a future issue.
- Check for replies and deduplicate by recipient and source. Keep drafts pending until the recipients and copy are approved. Respect opt-outs and community rules.
- Lead with an actionable written insight in communities. Provide audio only when requested or through a permitted profile link. Skip Product Hunt. On January 5–6, prepare Show HN only if the public tool is usable without signup. Follow the [Show HN rules](https://news.ycombinator.com/showhn.html).

## Decision on January 7

Lead with $120 billed annually, equivalent to $10 per month. The monthly plan is $15. The annual plan saves $60. Both have a 14-day refund guarantee. Five annual purchases collect $600. Four annual and two monthly purchases collect $510.

Count verified subscription payments received January 1–7 less refunds. Compare the $500 target with cold receipts separately from warm and unknown sources. Verify the actual customer relationship before treating a tagged sale as stranger validation. Check the Stripe balance and revisit refunds after the guarantee window.

The listening measure counts new cold sessions that complete each of their first three or four episodes in the window. Completion requires 90% web playback. The report excludes accounts sent a first-episode nudge. Private podcast apps provide no completion signal here. Count five cold fourth-episode finishers as the backup retention signal. Review cash and listening together before extending the sprint.
