import { esc } from './episodes.js';
import { CANCELLATION_REASONS } from '/src/cancellation.mjs';

function refundAmount(cents) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: cents % 100 ? 2 : 0,
    maximumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
}

function banner(confirmation) {
  return confirmation.kind === 'refund'
    ? `Refund started — ${refundAmount(confirmation.amount)} returns to your card in 5–10 business days.`
    : "Canceled — you won't be charged again.";
}

export function confirmationReply({ reasonCode, note }) {
  if (!reasonCode)
    return '<p class="body cancellation-prompt" id="cancellation-feedback-prompt">Optional: one tap helps us make PodForMe sharper for the next listener.</p>';
  const hasNote = !!note;
  return `<div class="cancellation-reply">
    <p class="body cancellation-prompt" id="cancellation-feedback-prompt" role="status">Thanks — logged.</p>
    <form id="cancellation-note-form">
      <label class="sr-only" for="cancellation-note">Want to add a quick note? (optional)</label>
      <div class="cancellation-note-row">
        <input class="body" id="cancellation-note" name="note" type="text" maxlength="500" autocomplete="off" enterkeyhint="send" placeholder="Want to add a quick note? (optional)" value="${esc(note ?? '')}" ${hasNote ? 'readonly' : ''}>
        <button class="body link-button cancellation-send" type="submit" ${hasNote ? 'disabled' : ''}>${hasNote ? 'Sent' : 'Send'}</button>
      </div>
    </form>
  </div>`;
}

export function confirmationContent(confirmation) {
  return `<main class="privacy-panel cancellation-confirmation">
    <section class="cancellation-banner" aria-labelledby="cancellation-heading">
      <h1 class="heading" id="cancellation-heading">${banner(confirmation)}</h1>
    </section>
    <section class="cancellation-feedback" aria-label="Cancellation feedback">
      <div data-cancellation-reply>${confirmationReply(confirmation)}</div>
      <div class="cancellation-reasons" role="group" aria-label="Cancellation reasons">
        ${CANCELLATION_REASONS.map(({ code, label }) => `<button type="button" class="body cancellation-chip" data-act="cancellation-reason" data-value="${code}" aria-pressed="${confirmation.reasonCode === code}">${label}</button>`).join('')}
      </div>
    </section>
    <div class="body live-error" role="alert"></div>
  </main>`;
}
