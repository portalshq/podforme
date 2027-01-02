import { Registry } from '@portalshq/analytics';

export const clientEventNames = [
  'page_viewed', 'cta_activated', 'funnel_viewed', 'funnel_started',
  'funnel_step_viewed', 'funnel_step_completed', 'funnel_step_back',
  'funnel_validation_failed', 'funnel_resume', 'funnel_completed', 'proof_viewed',
  'preview_viewed', 'preview_played', 'preview_listening_milestone',
  'media_started', 'media_engaged', 'media_progress', 'media_ended',
  'episode_completed', 'checkout_started', 'offer_viewed',
  'cancellation_confirmation_viewed',
];
export const serverEventNames = [
  'public_share_requested', 'email_player_opened', 'founding_advocate_unlocked',
  'referral_activated', 'subscription_created', 'referral_converted',
  'subscription_renewed', 'payment_succeeded', 'subscription_cancelled',
  'referral_arrived', 'episode_completed', 'feedback_submitted',
  'preview_generation_completed', 'episode_generated', 'preview_generation_started',
  'weekend_deep_dives_unlocked', 'gift_redeemed', 'gift_accepted', 'lifecycle_email_sent',
  'auth_result', 'logout_completed', 'checkout_result', 'billing_portal_opened',
  'cancellation_feedback_submitted', 'private_feed_requested', 'private_feed_audio_requested',
];
const string = { type: 'string', maxLength: 128, pattern: '^[a-zA-Z0-9_.:-]+$', required: false };
const number = { type: 'number', required: false };
const properties = Object.fromEntries([
  ...['funnel_id', 'funnel_session_id', 'funnel_version', 'variant', 'portals_provenance',
    'step_id', 'cta_id', 'media_id', 'preview_id', 'milestone', 'plan_key', 'offer_id',
    'proof_id', 'source_product', 'share_id', 'value', 'outcome', 'kind', 'currency',
    'reason_code', 'stage', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']
    .map(key => [key, string]),
  ...['step_index', 'elapsed_ms', 'listened_ms', 'amount', 'audio_seconds'].map(key => [key, number]),
  ['has_note', { type: 'boolean', required: false }],
]);
export const eventRegistry = new Registry();
for (const name of new Set([...clientEventNames, ...serverEventNames])) {
  eventRegistry.registerCustom({ name: 'custom.' + name, version: 1,
    purpose: 'Measure PodForMe ' + name.replaceAll('_', ' '), properties });
}
