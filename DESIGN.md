---
name: PodForMe
description: Your personal audio coach — custom daily briefings and mental models built around your exact goals.
colors:
  primary: "#609AFF"
  primary-ink: "#071122"
  canvas: "#090A0C"
  card: "#111A2B"
  control: "#17191E"
  hover: "#232731"
  selected: "#192842"
  line: "#323B4B"
  text: "#F5F7FC"
  muted: "#B3BECE"
  error: "#FFB3BB"
typography:
  heading:
    fontFamily: 'Inter, Aptos, "Segoe UI", system-ui, -apple-system, sans-serif'
    fontSize: 32px
    fontWeight: 500
    lineHeight: 1.16
    letterSpacing: "-0.035em"
  body:
    fontFamily: 'Inter, Aptos, "Segoe UI", system-ui, -apple-system, sans-serif'
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: normal
rounded:
  control: 10px
  card: 14px
spacing:
  row: 8px
  mobile: 16px
  desktop: 24px
  section: 16px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "12px 16px"
    height: 44px
  button-secondary:
    backgroundColor: "{colors.control}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "12px 16px"
    height: 44px
  answer:
    backgroundColor: "{colors.control}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
  answer-selected:
    backgroundColor: "{colors.selected}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
  input:
    backgroundColor: "{colors.control}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
    height: 44px
  show-card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.text}"
    rounded: "{rounded.card}"
    padding: 12px
  progress:
    backgroundColor: "{colors.hover}"
    height: 4px
---

## Overview

**Creative North Star: "A daily coaching syllabus built around what you want to master."**

Start with the member’s coaching goal below the hero. Ask about their focus areas on the next page, then preview a Curriculum of One session anchored to their goal. Calibrate their coaching style and blind spots before designing their 5-session syllabus, cover, playable preview, and same-day action drill.

Use editorial photography on the campaign page and square artwork for the show. Keep the questionnaire quiet and focused so the listener can move through it with one hand.

**Key Characteristics:**

- Near-black pages with dark navy reserved for primary cards.
- Medium-weight Inter with two text roles.
- Persistent progress and immediate feedback on each choice.

## Colors

Use one blue accent for primary actions, the current selection and the progress fill. Brighten primary buttons on hover. Keep the active text dark enough to read comfortably on the accent.

Use charcoal for questions, fields and secondary buttons. Reserve navy for the show identity, playback, generation status and offer. Keep topic colors inside the artwork. Pair status colors with visible text.

## Typography

Use `.heading` for questions, section titles, episode titles, answer names and the wordmark. Use `.body` for explanations, controls, prices beside their billing period, status and consent. Both use Inter at weight 500. The local Latin font is served from `public/media`.

Questions are 28px on phones and 32px from 620px. Supporting copy is 14px with a 1.5 line height and a maximum width of 65 characters. Use 13px for secondary details and 16px for form inputs. The campaign headline scales up to 72px on desktop.

## Elevation

Use flat surfaces, tonal contrast and spacing to establish hierarchy. Show keyboard focus with a 3px outline and a 3px offset. Keep the header and bottom action on an opaque canvas while the page scrolls. Use 4, 8, 12, 16, 24 and 32px spacing. Give cards and answer rows 12px of interior padding.

## Components

**Campaign.** Use a single editorial photograph with a direct headline and a playable example. Stack the content on phones and switch to two columns at 850px.

**Questionnaire.** Center the main column at 592px. Allow up to 1100px for topics and 980px for checkout and the listener app. Show the step 4 choices in two columns on desktop and one on smaller screens. Keep one primary action at the bottom. Show Back through step 8. From step 9 onward, restore the saved show and hide Back.

**Choices.** Make the whole row a button with `aria-pressed`. Inset the square checkmark by the shared 12px padding and use the parent’s 10px radius. Scale the checkmark from 76% to 100% on selection over 220ms. The label, supporting copy, artwork and checkmark all activate the button. Hover changes the background.

**Topics.** Place the goal question directly below the landing page hero. Show four sample covers above the topic search on step 2. Let the covers scroll horizontally on phones. Use two columns for topic cards on smaller screens and three from 850px. Keep search and selections mounted during filtering.

**Progress.** Keep the bar mounted across all twelve screens. The fill uses the current step divided by twelve. Round the displayed percentage only. Animate the fill over 420ms, screen entry over 240ms and selection feedback over 180ms. Swap the sample switcher preview with the same 180ms fade-and-rise. Smooth-scroll same-page CTA anchors while keeping step navigation instant. Honor reduced motion with instant state changes and scrolls.

**Episode list.** Use 40px photographic thumbnails, a title above the topic line and a right-aligned duration or playback status. Reuse the list for the sample, daily program, results, checkout and library. Pair the preview with an audio player and an AI narration disclosure.

**Checkout.** Match the campaign heading to the monthly price at 40px, or 32px for narrow phones. Use one primary action and state the billing period and cancellation terms. Confirm payment before sign-in.

**Cancellation confirmation.** Lead with a navy confirmation banner using the exact canceled or Stripe-verified refund copy. Put the muted prompt above six wrapping pill chips. Selected chips use the blue accent with dark ink. After a tap, replace the prompt with `Thanks — logged.`, an optional single-line note field, and a quiet Send link; below 480px, the field takes the full row and Send sits beneath it. Keep the confirmation header limited to Privacy and, when still available, My show.

## Do's and Don'ts

- Do lead with the question or outcome the listener needs.
- Do preserve focus, cursor position and scroll position when updating a choice.
- Do keep the saved preview available on return in the same browser.
- Don't add eyebrows, promotional badges, decorative numbering or emoji artwork.
- Don't use borders, shadows or movement for topic hover.
- Don't replace the page on a keystroke or a generation status check.
- Don't offer a second show or editable answers after generation starts.
