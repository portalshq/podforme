import { TOPIC_COVERS } from './topic-covers.js';
import { formatMoney, planCards, planTerms, planPrices } from './pricing.js';
import { GENERATION_STAGES, generationEstimate, etaLabel } from './generation-progress.js';
import { launchSamples } from './launch-samples.js';
import {
  artwork,
  esc,
  episodeList,
  GOAL_REVIEWS,
  listenerClipsSection,
  offerPreview,
  resolveSwitcher,
  SAMPLE_MATRIX,
  sampleSwitcher,
  showCard,
  sourceList,
  switcherPreview,
  switcherEpisode,
} from './episodes.js';
import { giftCard, listener, topicEditLabel, topicLabels } from './listener.js';
import { openTranscript } from './transcript.js';
import { confirmationContent, confirmationReply } from './confirmation.js';
import { icons } from './icons.js';
import { rotatedCovers, TASTE_COVERS } from '/src/taste-covers.mjs';
import {
  FUNNEL_STEPS,
  PROMPT_MIN_LENGTH,
  PROMPT_MAX_LENGTH,
  TASTE_SELECTION_LIMIT,
  TASTE_TEST_SIZE,
  fallbackTasteConcepts,
  DEFAULT_PROFILE,
  INITIAL_TOPIC_LIMIT,
  LIBRARY_TOPIC_LIMIT,
  deviceTimeZone,
  isValidEmail,
  // isValidPhone,
  resolveGoalParam,
  TOPICS,
  GOALS,
  FRUSTRATIONS,
  DEPTHS,
  STYLES,
  PRACTICALITY,
  ROUTINES,
  DURATIONS,
} from '/editorial.mjs';

const app = document.querySelector('#app');
const funnel = FUNNEL_STEPS.filter(step => step !== 'outcome');
const PROGRESS_STEPS = funnel.slice(0, funnel.indexOf('generate'));
const firstStep = funnel[0];
const routes = {
  motivation: '/',
  generate: '/preview',
  results: '/offer',
  checkout: '/offer',
  activation: '/today',
  confirmation: '/subscription/confirmation',
  login: '/login',
  privacy: '/privacy',
  terms: '/terms',
  pricing: '/pricing',
};
const topicsCatalog = TOPICS;

const limits = { topics: INITIAL_TOPIC_LIMIT, concepts: TASTE_SELECTION_LIMIT };

let state;
let profile;
let screen;
let opened;
let saving = false;
let saveTimer;
let pendingSave = Promise.resolve();
let navigationSaveVersion = 0;
let pollTimer;
let cancelTaste;
let topicQuery = '';
let topicDraft;
let selectedEpisode;
let loginEmail;
let testCode;
let generationTimer;
let generationPercent = 90;
let adMode = false;
let switcherGoal = 'decide';
let switcherStyle = 'clear';
function clearPaymentForm() {
  app.querySelector('[data-checkout-form]')?.remove();
  app.querySelector('[data-act="hosted-pay"]')?.remove();
  const pay = app.querySelector('[data-act="pay"]');
  if (pay) {
    pay.hidden = false;
    pay.disabled = false;
    pay.textContent = checkoutButtonLabel(pricingBreakdown());
  }
}

function rateText() {
  return formatMoney(state.offer.monthly_cents) + '/mo or ' + formatMoney(state.offer.annual_cents) + '/yr';
}

function formatClock(time24) {
  if (!time24 || !/^\d{2}:\d{2}$/.test(time24)) return '7:00 AM';
  const [hours, minutes] = time24.split(':').map(Number);
  const period = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 || 12;
  return `${hour12}:${String(minutes).padStart(2, '0')} ${period}`;
}

async function api(path, payload, signal) {
  const response = await fetch(
    path,
    payload === undefined
      ? { signal }
      : {
          method: 'POST',
          signal,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        },
  );
  const result = await response.json();
  if (!response.ok)
    throw Object.assign(Error(result.error || 'Something went wrong.'), {
      status: response.status,
      state: result.state,
    });
  return result;
}

function apply(next) {
  state = next;
  if (typeof next.followupOptIn === 'boolean') followups = next.followupOptIn;
  profile = { ...DEFAULT_PROFILE, ...structuredClone(next.profile) };
  if (!state.locked) profile.timezone = deviceTimeZone(profile.timezone);
}

async function saveProfile(draft, step) {
  const storedStep = state.editableSteps?.includes(step) ? step : state.editableSteps?.at(-1) || 'motivation';
  const saved = await api('/api/profile', { profile: draft, step: storedStep, revision: state.revision, ...(storedStep === 'email' ? { followups } : {}) });
  return { ...saved, step };
}

function track(name, properties = {}) {
  if (!state?.consent) return;
  void fetch('/api/event', {
    method: 'POST',
    keepalive: true,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, ...properties }),
  }).catch(() => {});
}

function eventStep(name) {
  track(name, { step_id: screen, elapsed_ms: Math.min(86400000, Math.max(0, Date.now() - opened)) });
}

function button(label, action, cls = 'button', disabled = false) {
  return `<button type="button" class="body ${cls}" data-act="${action}" ${disabled ? 'disabled' : ''}>${label}</button>`;
}

function logo(navigate = true) {
  const mark = `<span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>PodForMe.`;
  if (!navigate) {
    return `<span class="heading logo">${mark}</span>`;
  }
  return `<a class="heading logo" href="/" data-act="home" aria-label="PodForMe home">${mark}</a>`;
}

function hasProgress() {
  return state.locked || (state.started && !['landing', firstStep].includes(state.step) && !!profile.goal);
}

function header() {
  if (adMode) {
    return `<header class="container header header-stripped">${logo()}</header>`;
  }
  if (screen === 'confirmation') {
    return `<header class="container header">${logo()}<nav>
      <a class="body link-button" data-act="privacy" href="/privacy">Privacy</a>
      ${state.library ? button('My coaching', 'home', 'button small') : ''}
    </nav></header>`;
  }
  return `<header class="container header">${logo()}<nav>
    <!--<a class="body link-button" data-act="privacy" href="/privacy">Privacy</a>-->
    ${!state.library ? button('Sign in', 'login', 'link-button small') : ''}
    ${state.library ? button('My coaching', 'home', 'button small') : button(hasProgress() ? 'Resume my plan' : 'Build my coach', 'start', 'button small')}
  </nav></header>`;
}

function footer() {
  return `<footer class="container footer body"><span>© 2026 PodForMe · A Portals product</span>
    <a class="link-button" href="/pricing">Plans &amp; gifts</a>
    <a class="link-button" href="/terms">Terms and refunds</a>
    <a class="link-button" href="mailto:andreas@podforme.com">Support</a>
    ${button('Privacy and data', 'privacy', 'link-button')}
  </footer>`;
}

function icon(id) {
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">${icons[id]}</svg>`;
}

function pinnedClip() {
  const clip = state.sharedClip;
  if (!clip) return '';
  return `<section class="shared-clip" aria-label="Gifted coaching clip">
    <strong>${clip.name ? 'Shared by ' + esc(clip.name) : 'Shared with you'} · ${esc(clip.show)}</strong>
    <p class="body">${esc(clip.title)}</p>
    <audio controls preload="none" src="${esc(clip.audio)}"></audio>
    <p class="body">14 days free · Then ${rateText()} to keep your coaching plan. Cancel anytime.</p>
  </section>`;
}

function pricing() {
  const { passes } = state.offer;
  app.innerHTML = `${header()}<main class="privacy-panel pricing-page">
    <h1 class="heading">PodForMe coaching plans</h1>
    <p class="body">A daily Curriculum of One built around your goals, blind spots, and same-day action drills.</p>
    ${planCards(state.publicOffer || state.offer)}
    <p class="body">US dollars · ${planTerms(state.publicOffer || state.offer)}</p>
    <a class="button" href="/start">Build my coach</a>
    <section class="section-divider"><h2 class="heading">Give a Coaching Gift</h2>
      <p class="body">Gift a prepaid coach by email. It starts when your friend builds their coaching plan and ends automatically.</p>
      <form id="gift-pass-form">
        <div class="field"><label for="pass-email">Recipient’s email</label>
          <input id="pass-email" name="email" type="email" required maxlength="254" autocomplete="off"></div>
        <div class="plan-grid">${passes.map(pass => `<button class="button secondary" type="submit" name="months" value="${pass.months}">${pass.months} months · ${formatMoney(pass.cents)}</button>`).join('')}</div>
        <p class="body live-error" role="alert"></p>
      </form>
      <p class="body" role="status">${new URLSearchParams(location.search).get('gift') === 'complete' ? 'We’ll email your friend once Stripe confirms payment.' : ''}</p>
    </section></main>${footer()}`;
}

function coachingPillars() {
  return `<section class="proof-grid" aria-label="Coaching Pillars">
    <div><h2 class="heading">${icon('learn')}Tailored to your blind spots</h2><p class="body">Not just topics you like, but skills and challenges you’re actively working through.</p></div>
    <div><h2 class="heading">${icon('fit')}Progressive, not random</h2><p class="body">Each session builds on yesterday’s—like a structured syllabus designed around your goals.</p></div>
    <div><h2 class="heading">${icon('better')}Actionable in 5 minutes</h2><p class="body">Every session ends with one clear prompt or framework to apply that same day.</p></div>
  </section>`;
}

function landing() {
  if (state.sharedClip || state.passMonths) {
    app.innerHTML = `<main class="container gift-start">${logo(false)}${pinnedClip()}
      ${state.passMonths ? '<h1 class="heading">Your ' + state.passMonths + '-month Coaching Pass</h1>' : ''}
      ${motivation()}</main>`;
    return;
  }
  const cta = hasProgress() ? 'Resume my coaching plan' : 'Build my coach';
  app.innerHTML = `${header()}
    <main class="container">
      <section class="hero">
      <div class="hero-image">
        <img src="/media/listener.webp" width="900" height="1125" fetchpriority="high" alt="A professional listening to a coaching session on a city walk">
      </div>
        <div class="hero-copy">
          <h1 class="heading">Level up in 2027 5 minutes daily</h1>
          <p class="body">A personal audio coach made for the way you think. Discover useful ideas, master skills and enjoy stories chosen for you.</p>
          <div class="hero-actions">
            ${button(cta, 'start')}
            ${button('Hear a sample', 'sample', 'button secondary')}
            <p class="body note">Free personalized preview · No card required</p>
          </div>
        </div>
      </section>
      <section class="pillars-section" aria-label="Personal audio coaching pillars">${coachingPillars()}</section>
      ${motivation()}
      ${sampleSwitcher(switcherGoal, switcherStyle)}
      <!--${listenerClipsSection()}-->
      <section class="bottom-cta">
        <div><h2 class="heading">Turn 2027 into daily progress.</h2><p class="body">Stop consuming random content. 5 minutes daily from a personal coach tailored to what you're missing.</p></div>
        ${button(cta, 'start')}
      </section>
    </main>${footer()}`;
}

function stepProgress() {
  return `<div class="step-progress">
    <div class="body progress-label"><span></span><span></span></div>
    <div class="progress-track" role="progressbar" aria-label="Show setup" aria-valuemin="0" aria-valuemax="100"><span></span></div>
  </div>`;
}

function frame(content, bottom = '', intro = '') {
  clearPaymentForm();
  if (!app.querySelector('.funnel-shell')) {
    app.innerHTML = `<div class="funnel-shell">
      <header class="funnel-head">
        <div class="funnel-bar">
          ${button('Back', 'back', 'back')}
          ${stepProgress()}
          ${logo(false)}
        </div>
        ${pinnedClip()}
        <div class="funnel-intro"></div>
      </header>
      <main class="funnel-main"></main>
      <div class="funnel-bottom">
        <div><div class="body live-error" role="alert"></div><div class="actions"></div></div>
      </div>
    </div>`;
  }
  app.querySelector('.back').hidden = state.locked || (adMode && screen === 'topics');
  app.querySelector('.funnel-intro').innerHTML = intro;
  if (state.editingOffer && !state.locked) {
    app.querySelector('.funnel-intro').insertAdjacentHTML('afterbegin',
      button('Return to original offer', 'restore-offer', 'link-button offer-edit'));
  }
  app.querySelector('main').innerHTML = `<div class="screen-enter">${content}</div>`;
  app.querySelector('.actions').innerHTML = bottom;
  showError('');
}

function updateProgress() {
  const total = PROGRESS_STEPS.length;
  let step = PROGRESS_STEPS.indexOf(screen) + 1;
  let percent = Math.round(90 * step / total);
  if (screen === 'generate') {
    step = total + 1;
    const generation = state.preview?.generation;
    const estimate = generationEstimate(generation?.stage, generation?.started || Date.now());
    generationPercent = Math.max(generationPercent, estimate.percent);
    percent = state.preview?.status === 'ready' ? 100 : generationPercent;
  } else if (['checkout', 'results', 'activation'].includes(screen)) {
    step = total + 2;
    percent = 100;
  }
  if (step < 1) return;
  const progress = app.querySelector('.progress-track');
  if (!progress) return;
  progress.setAttribute('aria-valuenow', percent);
  progress.firstElementChild.style.transform = `scaleX(${percent / 100})`;
  app.querySelector('.progress-label span').textContent = `Step ${step} of ${total + 2}`;
  app.querySelector('.progress-label span:last-child').textContent = `${percent}% complete`;
}

function showError(message, scope = app) {
  const alert = scope.querySelector('.live-error');
  if (alert) alert.textContent = message;
}

function choice(item, group) {
  const value = String(item.id);
  const current = group === 'topics' && topicDraft ? topicDraft : profile[group];
  const selected = Array.isArray(current) ? current.includes(value) : String(current) === value;
  return `<button type="button" class="choice" data-act="choose" data-group="${group}" data-value="${esc(value)}" aria-pressed="${selected}">
    <span class="choice-copy">
      ${group === 'topics' ? (item.cover ? artwork(item.cover, 'topic-image') : icon(item.id)) : ''}
      ${group === 'concepts' ? artwork(item.cover) : ''}
      <span>
        ${item.format ? `<span class="body concept-format">${esc(item.format)}</span>` : ''}
        <span class="heading">${esc(item.label)}</span>
        ${item.desc ? `<span class="body">${esc(item.desc)}</span>` : ''}
      </span>
    </span>
    <span class="check" aria-hidden="true">✓</span>
  </button>`;
}

function choices(items, group, cls = 'stack-options') {
  return `<div class="${cls}">${items.map((item) => choice(item, group)).join('')}</div>`;
}

function canContinue() {
  switch (screen) {
    case 'motivation':
      return !!profile.goal;
    case 'topics':
      return profile.topics.length > 0 && profile.topics.length <= INITIAL_TOPIC_LIMIT;
    case 'taste':
      return !!(profile.depth && profile.style && profile.practical);
    case 'schedule':
      return !!(profile.duration && profile.routine && profile.time);
    case 'focusPrompt':
      return profile.focusPrompt.trim().length >= PROMPT_MIN_LENGTH;
    case 'tasteTest':
      return !!state.conceptOptions && profile.concepts.length > 0 && profile.concepts.length <= TASTE_SELECTION_LIMIT;
    case 'email':
      return isValidEmail(profile.email);
      // return isValidEmail(profile.email) && (!phoneDraft || (validPhone && alertConsent));
    default:
      return true;
  }
}

function nextButton(label = 'Continue', cls="button full") {
  return button(label, 'next', cls, !canContinue());
}

function motivation() {
  return `<section id="motivation" aria-labelledby="motivation-heading">
    ${stepProgress()}
    <h2 id="motivation-heading" class="heading" tabindex="-1">What do you want to master in 2027?</h2>
    <p class="body">Tap one goal to start building your personal coaching syllabus.</p>
    ${choices(GOALS, 'goal', 'goal-grid')}
    <div class="body live-error" role="alert"></div>
  </section>`;
}

const goalTopics = {
  ahead: ['artificial-intelligence', 'geopolitics', 'markets', 'economics', 'climate', 'politics', 'science', 'future-of-work', 'energy', 'cybersecurity'],
  career: ['career', 'leadership', 'negotiation', 'management', 'sales', 'marketing', 'product-design', 'artificial-intelligence', 'future-of-work', 'entrepreneurship'],
  learn: ['learning-how-to-learn', 'writing', 'language', 'software-engineering', 'photography', 'data-science', 'creativity', 'food', 'negotiation', 'artificial-intelligence'],
  habits: ['health', 'fitness', 'psychology', 'learning-how-to-learn', 'critical-thinking', 'writing', 'creativity', 'career', 'leadership', 'personal-finance'],
  decide: ['critical-thinking', 'psychology', 'economics', 'personal-finance', 'negotiation', 'leadership', 'relationships', 'investing', 'philosophy', 'data-science'],
  commute: ['critical-thinking', 'negotiation', 'writing', 'public-speaking', 'leadership', 'economics', 'psychology', 'artificial-intelligence', 'product-design', 'history'],
};

function selectedTopics() {
  return profile.topics.map((id) => topicsCatalog.find((item) => item.id === id)).filter(Boolean);
}

function sampleEpisode() {
  const goal = SAMPLE_MATRIX[profile.goal] ? profile.goal : 'decide';
  const item = SAMPLE_MATRIX[goal][profile.style] || SAMPLE_MATRIX[goal].clear;
  return { ...item, id: 'sample-' + goal + '-' + profile.style, preview: true };
}

function outcome() {
  const sample = sampleEpisode();
  const topics = selectedTopics().map(item => item.label).join(' · ');
  frame(
    `<h1 class="heading">Here’s what your coaching plan looks like.</h1>
    <p class="body">Your coaching topics · ${esc(topics)}</p>
    <section class="primary-card sample-format">
      <p class="body meta">${esc(sample.showName)}</p>
      ${offerPreview(sample.cover, sample)}
    </section>
    ${coachingPillars()}`,
    nextButton('Calibrate my coach'),
  );
}

function topicPicker(suggestions = []) {
  const shortLabels = {
    'interactive-entertainment': 'Games and entertainment',
    relationships: 'Relationships',
  };
  const options = topicsCatalog.map((item) => ({
    ...item,
    label: shortLabels[item.id] || item.label,
  }));
  const featured = suggestions.map(item => ({
    ...options.find(option => option.id === item.id),
    cover: TOPIC_COVERS[item.id],
  }));
  return `<div class="topic-picker" data-expanded="${!!topicDraft}">
    ${suggestions.length ? `<div data-topic-featured>
      ${choices(featured, 'topics', 'topic-grid topic-image-grid')}
    </div>` : ''}
    <div class="topic-bar">
      <label class="search-field topic-tools">
        <span class="search-icon" aria-hidden="true"></span>
        <input class="body" type="search" id="topic-search" value="${esc(topicQuery)}" placeholder="Search 50+ topics" aria-label="Search 50+ topics" aria-expanded="${!!topicDraft}" aria-controls="topic-results">
      </label>
    </div>
    <div id="topic-results" data-topic-results ${topicDraft ? '' : 'hidden'}>
      ${choices(options, 'topics', 'topic-pill-grid')}
      <p class="body no-results" role="status" hidden>Try a different search or clear the search to see all topics.</p>
    </div>
  </div>`;
}

function topics() {
  const goal = GOALS.find(item => item.id === profile.goal) || GOALS[0];
  const recommended = goalTopics[goal.id] || goalTopics.learn;
  const visibleCount = matchMedia('(max-width: 599px)').matches ? 8 : 10;
  const ids = [...new Set([...recommended.slice(0, 4), ...profile.topics, ...recommended])].slice(0, visibleCount);
  const suggestions = ids.map(id => topicsCatalog.find(item => item.id === id));
  topicQuery = '';
  frame(
    `<section class="browse-topics" aria-label="All topics">
      ${topicPicker(suggestions)}
    </section>`,
    nextButton(),
    `<h1 class="heading">${esc(goal.label)}</h1>
    <div class="topic-bar">
      <p class="body">Choose up to three coaching topics.
        <span class="topic-count" role="status">${profile.topics.length} of ${limits.topics} selected</span>
      </p>
    </div>`
  );
  filterTopics();
}

function filterTopics() {
  const picker = app.querySelector('.topic-editor .topic-picker') || app.querySelector('.topic-picker');
  if (!picker) return;
  const query = topicQuery.trim().toLowerCase();
  const results = picker.querySelector('[data-topic-results]');
  const featured = picker.querySelector('[data-topic-featured]');
  const expanded = !!topicDraft || picker.dataset.expanded === 'true' || !!query;
  const featuredIds = new Set([...featured?.querySelectorAll('.choice') || []].map(button => button.dataset.value));
  if (featured) featured.hidden = !!query;
  results.hidden = !expanded;
  picker.querySelector('#topic-search').setAttribute('aria-expanded', String(expanded));
  let matches = 0;
  for (const button of results.querySelectorAll('.choice')) {
    const item = topicsCatalog.find(item => item.id === button.dataset.value);
    const match = query
      ? [item.label, item.description, item.category, item.id].some(text => text.toLowerCase().includes(query))
      : !featuredIds.has(item.id);
    button.hidden = !match;
    if (match) matches++;
  }
  results.querySelector('.no-results').hidden = matches > 0;
}

function taste() {
  const groups = [
    ['Session depth', DEPTHS, 'depth'],
    ['Coaching style', STYLES, 'style'],
    ['Action focus', PRACTICALITY, 'practical'],
  ];
  frame(
    `<h1 class="heading">How should your coach work with you?</h1>
    <p class="body">Choose your depth, style, and action focus.</p>
    <div class="taste-groups">
      ${groups.map(([label, items, group]) => `<section class="taste-section">
        <h2 class="heading">${label}</h2>
        ${choices(items, group)}
      </section>`).join('')}
    </div>
    <details class="delivery-accordion qualifier" ${profile.frustrations.length ? 'open' : ''}>
      <summary class="body">What’s slowing your progress right now? (Optional)</summary>
      <div class="accordion-body">
        <p class="body meta">Choose one blind spot. Tap again to clear.</p>
        ${choices(FRUSTRATIONS, 'frustrations', 'option-grid frustration-grid')}
      </div>
    </details>`,
    nextButton(),
  );
}

function scheduleHint() {
  if (!profile.duration && !profile.routine) return 'Choose a session length and daily cue to set your delivery time.';
  if (!profile.duration) return 'Choose a session length to continue.';
  if (!profile.routine) return 'Choose a daily cue to set your delivery time.';
  return profile.time ? 'Your daily coaching session will be ready by this time.' : 'Enter a delivery time to continue.';
}

function schedule() {
  const lengths = DURATIONS.map((id) => ({ id, label: id + ' minutes' }));
  frame(
    `<h1 class="heading">When do you want to listen?</h1>
    <p class="body">Pick a session length and daily moment that fits your schedule.</p>
    <section class="taste-section">
      <h2 class="heading">Session length</h2>
      ${choices(lengths, 'duration', 'option-grid')}
    </section>
    <section class="taste-section">
      <h2 class="heading">Listening routine</h2>
      ${choices(ROUTINES, 'routine', 'option-grid routine-grid')}
    </section>
    <div class="field"><label class="body" for="time">Preferred listening time · ${esc(profile.timezone.replaceAll("_", " "))}</label>
      <input class="body" id="time" type="time" required ${profile.routine ? "" : "disabled"} value="${esc(profile.time)}">
      <span class="body meta" id="schedule-hint" role="status">${scheduleHint()}</span>
    </div>`,
    nextButton('Continue'),
  );
}

function focusPrompt() {
  const count = profile.focusPrompt.trim().length;
  const remaining = Math.max(0, PROMPT_MIN_LENGTH - count);
  const [first, second = first, third = first] = selectedTopics();
  const prompts = [
    `Give me a 5-minute daily drill to build real skill in ${first.label.toLowerCase()}.`,
    `What’s the #1 professional challenge most people face in ${second.label.toLowerCase()}?`,
    `Teach me one key principle for ${third.label.toLowerCase()} I can apply today.`,
    `Help me weigh the pros and cons of a real work decision involving ${first.label.toLowerCase()}.`,
  ];
  frame(
    `<h1 class="heading">What’s one decision, skill, or problem on your mind this month?</h1>
    <p class="body">Choose a coaching starting point or describe your exact situation.</p>
    <div class="starter-prompts">
      ${prompts.map(prompt => `<button type="button" class="body choice" data-act="starter" aria-pressed="${profile.focusPrompt === prompt}">${esc(prompt)}</button>`).join('')}
    </div>
    <section class="prompt-card primary-card">
      <div class="field">
        <label class="body" for="listener-name">Your first name <span class="meta">(optional)</span></label>
        <input class="body" id="listener-name" type="text" maxlength="60" value="${esc(profile.listenerName)}" placeholder="e.g., Sarah" autocomplete="given-name">
      </div>
      <div class="field">
        <label class="body" for="focus-prompt">What’s one decision, skill, or problem on your mind this month? <span class="meta">(required)</span></label>
        <textarea class="body" id="focus-prompt" rows="3" maxlength="${PROMPT_MAX_LENGTH}" placeholder="e.g., Deciding whether to hire our first sales lead or keep doing founder-led sales through Q2—and where my delegation blind spots are...">${esc(profile.focusPrompt)}</textarea>
        <div class="prompt-meta body meta">
          <span id="prompt-counter" class="${remaining === 0 ? 'counter-ready' : ''}">${
            remaining === 0 ? `${count} characters · Ready ✓` : `${count} / ${PROMPT_MIN_LENGTH} min characters (${remaining} more)`
          }</span>
        </div>
      </div>
    </section>
    `,
    nextButton('See my session ideas →'),
  );
}

function showConcepts(rotate = false) {
  app.querySelector('.actions').innerHTML = nextButton();
  const previous = new Set(state.conceptOptions.map(idea => idea.cover));
  const covers = rotate
    ? rotatedCovers(TASTE_COVERS.length).filter(cover => !previous.has(cover))
    : state.conceptOptions.map(idea => idea.cover);
  const ideas = state.conceptOptions.map((idea, index) => ({
    ...idea, cover: covers[index], label: idea.title, desc: idea.description,
  }));
  app.querySelector('.concept-grid').innerHTML = ideas.map(idea => choice(idea, 'concepts')).join('');
  app.querySelector('.concept-count').textContent = `${profile.concepts.length} of ${TASTE_SELECTION_LIMIT} selected`;
}

function loadConcepts() {
  const grid = app.querySelector('.concept-grid');
  const status = app.querySelector('.concept-count');
  const actions = app.querySelector('.actions');
  const topics = selectedTopics().map(topic => topic.id === 'artificial-intelligence' ? 'AI' : topic.label);
  const style = STYLES.find(item => item.id === profile.style)?.label || 'Direct & tactical';
  const messages = [
    `Targeting blind spots in ${topics.join(' & ')}…`,
    `Structuring ${style} coaching cadence…`,
    `Calibrating ${profile.duration}-minute action drill…`,
  ];
  let index = 0;
  status.textContent = messages[index];
  grid.innerHTML = Array.from({ length: TASTE_TEST_SIZE }, () => `
    <div class="choice concept-skeleton" aria-hidden="true">
      <span class="choice-copy">
        <span class="cover"></span>
        <span class="skeleton-lines"><i></i><i></i><i></i><i></i></span>
      </span>
    </div>`).join('');

  const revision = state.revision;
  let tasteRequest;
  const rotation = setInterval(() => {
    index = (index + 1) % messages.length;
    status.textContent = messages[index];
  }, 1800);
  const retry = setTimeout(() => {
    actions.innerHTML = '<button type="button" class="body link-button concept-retry">Retry</button>';
    actions.firstElementChild.addEventListener('click', () => {
      actions.replaceChildren();
      request();
    });
  }, 2800);
  const deadline = setTimeout(useFallback, 13000);
  cancelTaste = () => {
    clearInterval(rotation);
    clearTimeout(retry);
    clearTimeout(deadline);
    tasteRequest?.abort();
    cancelTaste = undefined;
  };
  function finish(options) {
    cancelTaste();
    state.conceptOptions = options;
    showConcepts();
  }
  function useFallback() {
    finish(fallbackTasteConcepts(profile.topics, revision));
  }
  async function request() {
    tasteRequest?.abort();
    const controller = new AbortController();
    tasteRequest = controller;
    try {
      const { conceptOptions } = await api('/api/taste-test', { revision }, controller.signal);
      if (controller.signal.aborted) return;
      if (!Array.isArray(conceptOptions) || conceptOptions.length !== TASTE_TEST_SIZE ||
          !conceptOptions.every(idea => idea?.id && idea.title && idea.format && idea.description && idea.cover))
        throw Error('Incomplete episode ideas');
      finish(conceptOptions);
    } catch (problem) {
      if (controller.signal.aborted) return;
      if (problem?.state) {
        cancelTaste();
        return handleError(problem);
      }
      useFallback();
    }
  }
  request();
}

function tasteTest() {
  frame(
    `<h1 class="heading">Which coaching session would you actually listen to?</h1>
    <!--<h1 class="heading">Which coaching session would you start with tomorrow?</h1>-->
    <p class="body">Choose up to three concepts. PodForMe learns what sounds interesting to you.</p>
    <p class="body meta concept-count" role="status"></p>
    <div class="stack-options concept-grid" role="group" aria-label="Coaching session ideas"></div>`,
  );
  if (state.conceptOptions) showConcepts(true);
  else loadConcepts();
}

let followups = false;
/* Daily alerts are paused until a messaging provider is connected.
let phoneDraft = '';
let validPhone = false;
let alertConsent = false;

*/
function episodeOutline() {
  const ideas = profile.conceptGuide || [];
  const topics = selectedTopics();
  const titles = ideas.map(idea => idea.title);
  for (const topic of topics) titles.push(topic.followUp, topic.angle);
  return [...new Set(titles)].slice(0, 3);
}

/* Restore the optional messaging controls inside emailStep when delivery is configured.
      ${state.recoverySms ? `<details class="delivery-accordion">
        <summary class="body">Text me a reminder (optional)</summary>
        <div class="accordion-body">
          ${state.smsVerified ? '<p class="body">Text reminders are on. Reply STOP to opt out.</p>' : `
          <div class="field"><label for="recovery-phone">Mobile number with country code</label>
            <input type="tel" id="recovery-phone" autocomplete="tel" placeholder="+1 555 123 4567"></div>
          <label class="body consent"><input type="checkbox" id="recovery-consent">
            <span>I agree to receive up to three SMS reminders about this show if I don’t subscribe. Reply STOP to opt out. Msg &amp; data rates may apply.</span>
          </label>
          <div class="field" hidden><label for="recovery-code">Verification code</label>
            <input id="recovery-code" inputmode="numeric" autocomplete="one-time-code"></div>
          ${button('Text me a code', 'verify-sms', 'secondary button small')}
          <p class="body meta" role="status" id="recovery-status"></p>`}
        </div>
      </details>` : ''}
      <details class="delivery-accordion" ${phoneDraft ? 'open' : ''}>
        <summary class="body">Get your daily link faster via text (Optional)</summary>
        <div class="accordion-body">
          <div class="channel-row" role="group" aria-label="Alert channel">
            <button type="button" class="body style-pill" data-act="alert-channel" data-value="sms" aria-pressed="${profile.alertChannel !== 'whatsapp'}">Text (SMS)</button>
            <button type="button" class="body style-pill" data-act="alert-channel" data-value="whatsapp" aria-pressed="${profile.alertChannel === 'whatsapp'}">WhatsApp</button>
          </div>
          <div class="field">
            <label class="body" for="alert-phone">Mobile number</label>
            <input class="body" id="alert-phone" type="tel" autocomplete="tel" maxlength="25" value="${esc(profile.alertPhone)}" placeholder="+1 (555) 234-5678">
          </div>
          <label class="body consent">
            <input type="checkbox" id="alert-consent" ${alertConsent ? 'checked' : ''}>
            <span>I agree to receive one daily PodForMe episode link by <span id="alert-method">${profile.alertChannel === 'sms' ? 'SMS' : 'WhatsApp'}</span> after subscribing.</span>
          </label>
          <p class="body meta">Optional. Reply STOP to opt out. Msg &amp; data rates may apply.</p>
          <p class="body meta" id="phone-hint" role="status"></p>
        </div>
      </details>
*/
function emailStep() {
  /* Restore with the daily alert controls.
  phoneDraft = profile.alertPhone;
  alertConsent = !!profile.alertConsent;
  validPhone = isValidPhone(phoneDraft);
  */
  frame(
    `<h1 class="heading">Your first three coaching sessions</h1>
    <ol class="body episode-outline">${episodeOutline().map(title => '<li>' + esc(title) + '</li>').join('')}</ol>
    <h2 class="heading">Save your coaching plan</h2>
    <p class="body meta">Estimated time to create and record your preview is about 2–3 minutes.</p>
    <p class="body">Lock in your first three sessions and open Session 1 right here${state.previewEmail ? ' (we\'ll email you a backup link)' : ''}.</p>
    <section class="primary-card email-card">
      <div class="field">
        <label class="body" for="lead-email">Email address</label>
        <input class="body" id="lead-email" type="email" ${state.passMonths ? 'readonly' : ''} autocomplete="email" maxlength="254" required value="${esc(profile.email)}" placeholder="you@email.com">
        <p class="body meta email-reassurance">No spam. Unsubscribe anytime. <a href="/privacy" target="_blank" rel="noopener">Privacy and data</a></p>
      </div>
      ${state.followups ? `<label class="body consent">
        <input type="checkbox" id="followups" ${'checked'}>
        <span>Email me session reminders, coaching drills, and offers. Opt out anytime.</span>
      </label>` : ''}
    </section>`,
    nextButton('Build my custom session →'),
  );
}

function generate() {
  if (state.preview?.status === 'failed') {
    frame(
      `<h1 class="heading">We couldn’t finish your coaching plan.</h1>
      <p class="body">${esc(state.preview.error)}</p>`,
      button('Try again', 'retry', 'button full'),
    );
    return;
  }
  generationPercent = 90;
  frame(`<div class="generation-stage">
    <h1 class="heading">Designing your 2027 coaching syllabus…</h1>
    <p class="body">Tailoring Session 1 to your goals and focus prompt.</p>
    ${profile.focusPrompt ? `<p class="body meta generation-echo">“${esc(profile.focusPrompt)}”</p>` : ''}
    <p class="body meta generation-eta" role="status"></p>
    <div class="primary-card generation-list body" role="status">
      ${GENERATION_STAGES.map(({ label }) => `<div><span class="marker" aria-hidden="true"></span><span>${esc(label)}</span></div>`).join('')}
    </div>
    <div class="research-sources">${sourceList(state.preview?.sources, 'Primary research sources')}</div>
  </div>`);
  updateGeneration();
  if (screen !== 'generate') return;
  generationTimer = setInterval(updateGeneration, 1000);
  pollTimer = setTimeout(refreshPreview, 2000);
}

function updateGeneration() {
  if (state.preview?.status === 'ready') return navigate('checkout', true);
  const generation = state.preview?.generation;
  const estimate = generationEstimate(generation?.stage, generation?.started || Date.now());
  const eta = app.querySelector('.generation-eta');
  const label = generation?.retryAt > Date.now()
    ? 'Retrying your saved generation shortly…'
    : etaLabel(estimate.remaining);
  if (eta && eta.textContent !== label) eta.textContent = label;
  app.querySelectorAll('.generation-list > div').forEach((row, index) => {
    const status = index < estimate.index ? 'done' : index === estimate.index ? 'working' : 'waiting';
    if (row.dataset.status !== status) row.dataset.status = status;
  });
  updateProgress();
}

function previewEpisode() {
  return {
    ...state.preview.content.episodes[0],
    id: 'personal-preview',
    preview: true,
    actionPrompt: state.preview.content.actionPrompt,
    audio: state.preview.audio,
    sources: state.preview.sources,
  };
}

let checkoutBilling = 'annual';

function pricingBreakdown() {
  const monthly = checkoutBilling === 'monthly';
  return { monthly, totalCents: planPrices(state.offer)[checkoutBilling], suffix: monthly ? '/mo' : '/yr' };
}

function checkoutButtonLabel(p) {
  return 'Start coaching · ' + formatMoney(p.totalCents) + ' due today';
}

function checkoutActions() {
  const p = pricingBreakdown();
  return `${button(checkoutButtonLabel(p), 'pay', 'button full')}
    <p class="body meta action-note">${planTerms(state.offer)}</p>
    ${state.canReturnToGift ? '<button class="body link-button" data-act="gift-return">Return to my coaching plan</button>' : ''}`;
}

function checkout() {
  const show = state.preview.content;
  if (state.gift) {
    const term = state.passMonths ? state.passMonths + '-month Coaching Pass' : '14-day coaching pass';
    frame(`<h1 class="heading">Your ${term}</h1>
      <p class="body">No card or automatic renewal. After the gift, the standard rate is ${rateText()}.</p>
      ${offerPreview(show.cover, previewEpisode())}
      <p class="body" role="status" id="gift-status"></p>`,
      button('Email my activation link', 'gift', 'button full'));
    return;
  }
  const goal = GOALS.find(item => item.id === profile.goal);
  const topics = selectedTopics();
  const topic = topics[0]?.label || goal?.label || 'daily';
  const review = GOAL_REVIEWS[profile.goal];
    const depthLabel = DEPTHS.find((item) => item.id === profile.depth)?.label || 'Balanced explanation';
  const styleLabel = STYLES.find((item) => item.id === profile.style)?.label || 'Clear and concise';
  const practicalLabel = PRACTICALITY.find((item) => item.id === profile.practical)?.label || 'Practical application';
  const deliveryTime = formatClock(profile.time);

  const deliveryEmail = state.paymentEmail || profile.email;
  const p = pricingBreakdown();
  const topicText = topics.map((item) => item.label).join(', ') || 'Decision-making, History, Productivity';
  const routine = ROUTINES.find((item) => item.id === profile.routine) || ROUTINES[0];
  frame(
    `${state.reactivation ? '<p class="body">Your Founding Advocate rate is locked.</p>' : ''}
    <div class="activation-cart">
      <header class="cart-header">
        ${state.canEditOffer ? button('Edit answers', 'edit-answers', 'link-button offer-edit') : ''}
        <h1 class="heading">Your 2027 personal coach is ready</h1>
        <p class="body meta">${esc(goal.short)}, ${profile.duration} minutes each ${esc(ROUTINES.find(item => item.id === profile.routine)?.id.toLowerCase())} at ${esc(formatClock(profile.time))}.</p>
      </header>
      <section class="primary-card cart-preview-card" aria-label="Session 1 preview">
        <p class="body">${esc(show.name)}</p>
        ${offerPreview(show.cover, previewEpisode())}
      </section>

      <details class="primary-card summary-accordion" open>
        <summary class="summary-row">
          <span class="heading">${esc(show.name)}<br>Daily ${profile.duration}-min session</span>
          <span class="body summary-price" data-plan-price>${formatMoney(p.totalCents)}${p.suffix}</span>
        </summary>
        <dl class="summary-details body">
          <ul class="body benefit-list">
            <li><strong>Tailored to your blind spots:</strong> daily sessions built around your goal and monthly challenge</li>
            <!--<li><strong>Progressive, not random:</strong> every session builds on yesterday’s and adapts to your Useful / Skip feedback</li>-->
            <li><strong>Actionable in ${profile.duration} minutes:</strong> ends with a same-day drill plus verified sources</li>
            <li><strong>Listen: </strong> Apple Podcasts and podforme.com</li>
          </ul>
        </dl>

        <dl class="summary-details body">
          <div><dt>Goal</dt><dd>${esc(goal.label)}</dd></div>
          <div><dt>Topics</dt><dd>${esc(topicText)}</dd></div>
          ${profile.focusPrompt ? `<div><dt>Your focus</dt><dd>“${esc(profile.focusPrompt)}”</dd></div>` : ''}
          <div><dt>Style</dt><dd>${esc(depthLabel)} · ${esc(styleLabel)} · ${esc(practicalLabel)}</dd></div>
          <div><dt>Schedule</dt><dd>${profile.duration} minutes · ${esc(routine.label)} · ${esc(deliveryTime)}</dd></div>
          <div><dt data-plan-label>${p.monthly ? 'Monthly' : 'Annual'} plan</dt><dd data-plan-price>${formatMoney(p.totalCents)}${p.suffix}</dd></div>
          <div class="summary-total"><dt>Due today</dt><dd data-plan-total>${formatMoney(p.totalCents)}</dd></div>
        </dl>
      </details>

      <section class="risk-banner" aria-label="Refund guarantee">
        <span class="shield-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" class="icon"><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z"/><path d="M9.5 12.2l1.8 1.8 3.7-4"/></svg>
        </span>
        <div>
          <h2 class="heading">14-day full refund. Cancel anytime.</h2>
          <p class="body">Cancel within 14 days of your first payment for a full refund. Your access ends when we issue the refund. <a href="/terms">Refund policy</a></p>
        </div>
      </section>

      ${planCards(state.offer, checkoutBilling)}

      <figure class="primary-card proof-quote" aria-label="Listener review">
      <figcaption class="body meta"><strong>${esc(review.author)}</strong> · ${esc(review.context)}</figcaption>
      <blockquote class="body">“${esc(review.quote)}”</blockquote>
      <p class="body meta proof-badge">${esc(review.badge)}</p>
      </figure>

       <section class="primary-card final-summary" aria-label="Order summary">
        <dl class="summary-details body">
          <div><dt data-coach-label>${p.monthly ? 'Monthly' : 'Annual'} coach</dt><dd data-plan-price>${formatMoney(p.totalCents)}${p.suffix}</dd></div>
          <div class="summary-total">
            <dt>Total due today</dt>
            <dd><span data-plan-total>${formatMoney(p.totalCents)}</span> <span class="meta" data-plan-renewal>(${p.monthly ? 'renews monthly' : 'renews in 12 months'} · cancel anytime)</span></dd>
          </div>
        </dl>
        <dl class="body delivery-row">
          <svg viewBox="0 0 24 24" class="icon" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>
          <span class="body meta">Use ${esc(deliveryEmail)} to sign in after checkout.</span>
        </dl>
      </section>
    </div>`,
    checkoutActions(),
  );
}

function testCheckout() {
  const p = pricingBreakdown();
  frame(`<h1 class="heading">Test checkout</h1>
    <section class="primary-card checkout-card">
      <h2 class="heading">${esc(state.preview?.content?.name || "Your daily show")}</h2>
      <p class="body">${formatMoney(p.totalCents)}${p.suffix} (${p.monthly ? 'Monthly' : 'Annual'})</p>
      <p class="body">Simulate a successful subscription. No card or payment is required.</p>
      ${button('Complete test checkout', 'confirm-test', 'button full')}
      ${button('Return to offer', 'cancel-test', 'link-button')}
    </section>`);
  app.querySelector('.back').hidden = false;
  app.querySelector('.back').dataset.act = 'cancel-test';
}

function login() {
  const email = state.paymentEmail || loginEmail || profile.email || '';
  const paid = !!state.paymentEmail;
  const code = !!loginEmail;
  app.innerHTML = `${header()}<main class="privacy-panel login">
    <h1 class="heading">${paid ? 'Access your coach' : 'Sign in to PodForMe'}</h1>
    <p class="body">${
      testCode && code
        ? 'Your test code is <strong>' + esc(testCode) + '</strong>. Enter it below to access your coach.'
        : code
        ? 'Enter the six-digit code we sent to ' + esc(email) + '.'
        : paid
          ? (state.offer.mobileTest ? 'Test payment confirmed. Request a code for ' : 'Payment confirmed. We’ll send a sign-in code to ') + esc(email) + '.'
          : 'Use the email address you entered at checkout.'
    }</p>
    <form id="login-form">
      ${
        code
          ? '<div class="field"><label class="body" for="code">Sign-in code</label><input class="body" name="code" id="code" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required></div>'
          : paid
            ? ''
            : `<div class="field"><label class="body" for="email">Email address</label><input class="body" id="email" name="email" type="email" autocomplete="email" maxlength="254" value="${esc(email)}" required></div>`
      }
      <button class="body button full" type="submit">${code ? 'Access my coaching' : state.offer.mobileTest ? 'Show my test code' : 'Send my code'}</button>
    </form>
    ${code ? button('Send a new code', 'resend', 'link-button') : ''}
    <div class="body live-error" role="alert"></div>
  </main>${footer()}`;
}

function activation() {
  app.innerHTML = listener(state.library, selectedEpisode);
  if (state.canUpgrade) {
    const prices = planPrices(state.offer);
    app.querySelector('.subscription-actions').insertAdjacentHTML('afterbegin',
      button('Switch to annual · Save ' + formatMoney(prices.savings) + '/year', 'annual-upgrade', 'link-button'));
  }
  if (state.offer.mobileTest) {
    app.querySelector('[data-act="billing"]').textContent = 'Test subscription';
  }
  pollTimer = setTimeout(refreshLibrary, state.library.episodes[0]?.status === 'generating' ? 3000 : 60000);
}

function confirmation() {
  app.innerHTML = `${header()}${confirmationContent(state.cancellation)}${footer()}`;
}

function updateCancellationReply() {
  app.querySelector('[data-cancellation-reply]').innerHTML = confirmationReply(state.cancellation);
  app.querySelectorAll('[data-act="cancellation-reason"]').forEach((chip) => {
    chip.setAttribute('aria-pressed', String(chip.dataset.value === state.cancellation.reasonCode));
  });
}

async function selectCancellationReason(element) {
  saving = true;
  const reasons = element.closest('.cancellation-reasons');
  reasons.setAttribute('aria-busy', 'true');
  showError('');
  try {
    const saved = await api('/api/cancellation/feedback', { reason_code: element.dataset.value });
    state.cancellation.reasonCode = saved.reason_code;
    state.cancellation.note = saved.note;
    updateCancellationReply();
  } catch (problem) {
    showError(problem.message);
  } finally {
    saving = false;
    reasons.removeAttribute('aria-busy');
  }
}

async function sendCancellationNote(form) {
  const input = form.elements.note;
  const submit = form.querySelector('button[type="submit"]');
  if (!input.value.trim()) return input.focus();
  saving = true;
  submit.disabled = true;
  showError('');
  try {
    const saved = await api('/api/cancellation/feedback', { note: input.value });
    state.cancellation.note = saved.note;
    input.value = saved.note ?? '';
    input.readOnly = true;
    submit.textContent = 'Sent';
  } catch (problem) {
    showError(problem.message);
  } finally {
    saving = false;
    submit.disabled = !input.readOnly;
  }
}

function editTopics() {
  const { ids, version } = state.library.topics;
  const draft = [...ids];
  topicDraft = draft;
  topicQuery = '';
  const dialog = document.createElement('dialog');
  dialog.className = 'topic-editor';
  dialog.setAttribute('aria-labelledby', 'edit-heading');
  dialog.innerHTML = `<h2 class="heading" id="edit-heading">Your coaching topics</h2>
    <p class="body">Choose up to ${LIBRARY_TOPIC_LIMIT} topics for future sessions.
      <span class="topic-count" role="status">${ids.length} of ${LIBRARY_TOPIC_LIMIT} selected</span>
    </p>
    ${topicPicker()}
    <div class="body live-error" role="alert"></div>
    <div class="actions">
      ${button('Cancel', 'cancel-topics', 'button secondary')}
      ${button('Save coaching topics', 'save-topics')}
    </div>`;
  dialog.dataset.version = version;
  dialog.addEventListener('close', () => {
    if (topicDraft === draft) topicDraft = undefined;
    dialog.remove();
  });
  app.append(dialog);
  dialog.showModal();
}

async function saveTopics() {
  const dialog = app.querySelector('.topic-editor');
  const submit = dialog.querySelector('[data-act="save-topics"]');
  saving = true;
  submit.disabled = true;
  try {
    const next = await api('/api/topics', { topics: topicDraft, version: Number(dialog.dataset.version) });
    dialog.close();
    apply(next);
    if (next.library.topics.version) app.querySelector('[aria-label="Up next in your syllabus"]')?.remove();
    app.querySelector('.library-topics').textContent = topicLabels(next.library.topics.ids);
    app.querySelector('.topic-status').textContent = 'Coaching topics saved for future sessions.';
  } catch (problem) {
    showError(problem.message, dialog);
    if (problem.status === 409) {
      const next = await api('/api/session').catch(() => null);
      if (next?.library) apply(next);
    }
  } finally {
    saving = false;
    submit.disabled = false;
  }
}

// Track elapsed playback separately from the seek position. The server only counts
// completed listening after receiving the corresponding played time.
const playback = new WeakMap();

function playbackState(audio) {
  if (!playback.has(audio)) playback.set(audio, {
    wall: performance.now(), position: audio.currentTime, seconds: 0, listened: 0, chain: Promise.resolve(),
  });
  return playback.get(audio);
}

function refreshTopicEdit(topics) {
  const edit = app.querySelector('[data-act="edit-topics"]');
  if (!edit || !topics) return;
  edit.disabled = !topics.canEdit;
  edit.textContent = topicEditLabel(topics);
}

function sendPlayback(audio, state, opening = false) {
  const id = audio.dataset.mediaId;
  if (!state?.library?.episodes.some(ep => ep.id === id && ep.audio)) return;
  const entry = playbackState(audio);
  if (!opening && !entry.seconds) return;
  const seconds = Math.min(60, entry.seconds);
  entry.seconds -= seconds;
  const position = audio.currentTime;
  entry.chain = entry.chain.then(async () => {
    const result = await api('/api/progress', { id, seconds: position, playedSeconds: seconds });
    if (state?.library && result.topics) {
      state.library.topics = result.topics;
      refreshTopicEdit(result.topics);
    }
    if (state?.library && result.advocacy) {
      const changed = state.library.advocacy?.eligible !== result.advocacy.eligible;
      state.library.advocacy = result.advocacy;
      if (changed) refreshGiftCard();
    }
  }).catch(() => { entry.seconds = Math.min(60, entry.seconds + seconds); });
}

function trackPlayback(audio, name) {
  const media_id = audio.dataset.mediaId;
  const preview_id = media_id === 'personal-preview' ? state.preview?.id : undefined;
  const listened_ms = Math.round(playbackState(audio).listened * 1000);
  track(name, { media_id, preview_id, listened_ms, step_id: screen });
}

app.addEventListener('playing', event => {
  const audio = event.target;
  if (!audio.matches('audio.tracked-audio')) return;
  const entry = playbackState(audio);
  entry.wall = performance.now();
  entry.position = audio.currentTime;
  if (!entry.started && state.consent) {
    entry.started = true;
    trackPlayback(audio, 'media_started');
    if (audio.dataset.mediaId === 'personal-preview') trackPlayback(audio, 'preview_played');
  }
  sendPlayback(audio, state, true);
}, true);

app.addEventListener('timeupdate', event => {
  const audio = event.target;
  if (!audio.matches('audio.tracked-audio')) return;
  const entry = playbackState(audio);
  const now = performance.now();
  const elapsed = Math.max(0, (now - entry.wall) / 1000);
  const delta = audio.currentTime - entry.position;
  if (!audio.paused && !audio.seeking && delta > 0 && delta <= elapsed + 1) {
    const played = Math.min(delta, elapsed);
    entry.seconds += played;
    if (state.consent) {
      const previous = entry.listened;
      entry.listened += played;
      if (previous < 10 && entry.listened >= 10) {
        trackPlayback(audio, 'media_engaged');
        if (audio.dataset.mediaId === 'personal-preview') trackPlayback(audio, 'preview_listening_milestone');
      }
      if (Math.floor(entry.listened / 30) > Math.floor(previous / 30)) trackPlayback(audio, 'media_progress');
    }
  }
  entry.wall = now;
  entry.position = audio.currentTime;
  if (entry.seconds >= 10) sendPlayback(audio, state);
}, true);

app.addEventListener('seeking', event => {
  const audio = event.target;
  if (!audio.matches('audio.tracked-audio')) return;
  const entry = playbackState(audio);
  entry.wall = performance.now();
  entry.position = audio.currentTime;
}, true);

for (const eventName of ['pause', 'ended']) app.addEventListener(eventName, event => {
  const audio = event.target;
  if (!audio.matches('audio.tracked-audio')) return;
  if (eventName === 'ended' && playbackState(audio).started) trackPlayback(audio, 'media_ended');
  sendPlayback(audio, state);
}, true);

function refreshGiftCard() {
  const current = state.library?.episodes.find(ep => ep.id === selectedEpisode && ep.audio) ||
    state.library?.episodes.find(ep => ep.audio);
  const card = app.querySelector('.gift-card');
  if (card) card.remove();
  const markup = giftCard(state.library?.advocacy, current);
  if (markup) app.querySelector('.listening')?.insertAdjacentHTML('afterend', markup);
}

async function shareEpisodeOnce(button, id) {
  const status = button.closest('.listening').querySelector('.clip-status');
  button.disabled = true;
  status.textContent = 'Preparing your public clip…';
  try {
    const linkPromise = api('/api/episode-share', { episode: id })
      .then(({ url }) => new URL(url, location.origin).href);
    // Start clipboard access during the click on browsers that support deferred clipboard data.
    let pendingCopy;
    if (!navigator.share && navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
      try {
        const item = new ClipboardItem({
          'text/plain': linkPromise.then(link => new Blob([link], { type: 'text/plain' })),
        });
        pendingCopy = navigator.clipboard.write([item]).then(() => true, () => false);
      } catch { /* Fall back to copying the resolved link. */ }
    }
    const link = await linkPromise;
    if (pendingCopy && await pendingCopy) {
      status.textContent = 'Public clip link copied.';
      return;
    }
    if (navigator.share && (!navigator.userActivation || navigator.userActivation.isActive)) {
      try {
        await navigator.share({ title: 'PodForMe clip', url: link });
        status.textContent = 'Clip shared.';
        return;
      } catch (problem) {
        if (problem.name === 'AbortError') {
          status.textContent = 'Sharing canceled.';
          return;
        }
      }
    }
    try {
      await navigator.clipboard.writeText(link);
      status.textContent = 'Public clip link copied.';
    } catch {
      status.replaceChildren('Public clip: ');
      const anchor = document.createElement('a');
      anchor.href = link;
      anchor.textContent = 'Open clip link';
      status.append(anchor);
    }
  } catch (problem) {
    status.textContent = problem.message || 'Couldn’t create the clip. Please try again.';
  } finally {
    button.disabled = false;
  }
}

async function shareClip(id, gift = true) {
  const dialog = document.createElement('dialog');
  dialog.className = 'topic-editor';
  dialog.innerHTML = `<h2 class="heading">Share your clip</h2>
    <p class="body">${gift
      ? 'Create a public 30-second clip with your show name and first name, if provided. Your private feed stays private.'
      : 'Anyone with the link can hear the first minute and see the title, takeaway, action prompt and source links.'}</p>
    <button class="body button" data-act="publish-clip">Create public clip</button>
    <button class="body link-button" data-act="close-share">Close</button>
    <div class="body share-result" role="status"></div>`;
  dialog.dataset.episode = id;
  dialog.dataset.gift = String(gift);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  app.append(dialog);
  dialog.showModal();
}

async function publishClip(button) {
  const dialog = button.closest('dialog');
  button.disabled = true;
  const result = dialog.querySelector('.share-result');
  try {
    const gift = dialog.dataset.gift === 'true';
    const { url, minutes, sources } = await api(gift ? '/api/share' : '/api/episode-share', { episode: dialog.dataset.episode });
    result.replaceChildren();
    const message = document.createElement('textarea');
    message.rows = 6;
    message.setAttribute('aria-label', 'Edit your share message');
    message.value = gift
      ? 'I’ve been using a ' + minutes + '-minute daily audio coach built around my goals and blind spots. This session stood out—you can build your own coaching plan free for 14 days (and we each get a month free if you stick with it): ' + url
      : 'Here’s a minute from today’s briefing on PodForMe. ' + url;
    const field = document.createElement('input');
    field.value = url;
    field.readOnly = true;
    field.setAttribute('aria-label', 'Public clip link');
    const copy = document.createElement('button');
    copy.className = 'body button secondary';
    copy.textContent = 'Copy share text';
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(message.value); copy.textContent = 'Copied'; }
      catch { message.select(); }
    });
    result.append(message, field, copy);
    if (sources?.length) {
      const creator = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Thank a source author';
      creator.append(summary);
      for (const source of sources) {
        const draft = document.createElement('textarea');
        draft.rows = 4;
        draft.setAttribute('aria-label', 'Message for the author of ' + source.title);
        draft.value = 'Your post “' + source.title + '” inspired today’s brief. Here’s the one-minute clip. ' + url;
        creator.append(draft);
      }
      result.append(creator);
    }
    if (navigator.share) {
      const share = document.createElement('button');
      share.className = 'body button secondary';
      share.textContent = 'Share';
      share.addEventListener('click', () => void navigator.share({ text: message.value }).catch(() => {}));
      result.append(share);
    }
    button.hidden = true;
  } catch (problem) {
    result.textContent = problem.message;
    button.disabled = false;
  }
}

async function refreshLibrary() {
  try {
    const next = await api('/api/session');
    if (screen !== 'activation') return;
    if (!next.library) {
      apply(next);
      return navigate(state.step, true);
    }
    const previous = state.library.episodes[0];
    const current = next.library.episodes[0];
    apply(next);
    refreshGiftCard();
    refreshTopicEdit(next.library.topics);
    if (current?.status !== previous?.status || current?.id !== previous?.id) {
      const audio = app.querySelector('audio');
      if (audio && !audio.paused) {
        app.querySelector('.episode-update').textContent = 'Your new coaching session is ready.';
        audio.addEventListener('ended', () => navigate('activation', true), { once: true });
        return;
      }
      navigate('activation', true);
    } else {
      if (current?.status === 'generating') {
        refreshSources(previous.sources, current.sources, 'Research for your next session');
      }
      pollTimer = setTimeout(refreshLibrary, current?.status === 'generating' ? 3000 : 60000);
    }
  } catch {
    if (screen === 'activation') pollTimer = setTimeout(refreshLibrary, 5000);
  }
}

/* Restore with the daily alert controls in privacy().
    <p class="body">If you opt in to text alerts, we save your number, preferred channel and consent for daily episode links. Reply STOP to opt out of messages.</p>
*/
function terms() {
  app.innerHTML = `${header()}<main class="privacy-panel">
    <h1 class="heading">PodForMe terms of service</h1>
    <p class="body">PodForMe is a personal audio coaching service from Portals. Your sessions are for personal use. Keep your private podcast link to yourself. Share clips using the sharing tools in your account.</p>
    <p class="body">Access to your sessions ends when your subscription expires. Permission to listen to downloaded episodes ends at the same time. Please remove downloaded copies when your access ends.</p>
    <h2 class="heading">Plans and renewals</h2>
    <p class="body">You pay the price shown at checkout when you subscribe. Monthly plans renew each month and annual plans renew each year until you cancel. Your free preview does not start a subscription.</p>
    <h2 class="heading">Cancellation and refunds</h2>
    <p class="body">Sign in to <a href="/today">My coaching</a>, choose Cancel subscription and confirm in Stripe. You can also <a href="mailto:andreas@podforme.com?subject=PodForMe%20cancellation%20and%20refund">email us</a> from the address you used at checkout.</p>
    <p class="body">Cancel within 14 days of your first subscription payment for a full refund to your original payment method. Your access ends when we issue the refund. It may take 5–10 business days to appear on your statement.</p>
    <p class="body">After that window, cancellation stops your next renewal. You keep access until the end of the paid period. The guarantee covers the first subscription payment. Your rights under applicable law still apply.</p>
    <h2 class="heading">Coaching gifts</h2>
    <p class="body">A gift is a single payment. The recipient’s access begins at activation and ends after the purchased term. Gifts do not renew. For gift support or a refund request, email us with your receipt.</p>
    <h2 class="heading">Support</h2>
    <p class="body">Contact <a href="mailto:andreas@podforme.com">andreas@podforme.com</a> for help with your account, billing or a refund. See <a href="/privacy">Privacy and data</a> for how we handle your information.</p>
  </main>${footer()}`;
}

function privacy() {
  app.innerHTML = `${header()}<main class="privacy-panel">
    <h1 class="heading">Privacy and data</h1>
    <p class="body">Subscriptions fund PodForMe. Your goals stay out of ad profiles.</p>
    <p class="body">Your choices and preview are saved in a private session on this browser. We use your email for your preview link, delivery, sign-in and account access. You can opt out of follow-ups at any time.</p>
    <p class="body">Optional analytics start when you open PodForMe. Uncheck the box below to opt out. We keep operational records for preview generation and recovery. Optional analytics exclude your email, transcripts and source content.</p>
    <label class="body consent"><input id="analytics-consent" type="checkbox" ${state.consent ? 'checked' : ''}><span>Allow optional product analytics to improve PodForMe.</span></label>
    <section class="section-divider">
      <h2 class="heading">Delete your data</h2>
      <p class="body">Remove this session, its generated preview and analytics.</p>
      ${button('Delete this session', 'delete', 'button secondary')}
    </section>
    <div class="body live-error" role="alert"></div>
  </main>${footer()}`;
}

const pages = {
  login,
  motivation: landing,
  topics,
  outcome,
  taste,
  schedule,
  focusPrompt,
  tasteTest,
  email: emailStep,
  generate,
  results: checkout,
  checkout,
  activation,
  confirmation,
  privacy,
  terms,
  pricing,
};

function showGoals() {
  const section = app.querySelector('#motivation');
  section?.scrollIntoView({ block: 'start' });
  section?.querySelector('h2')?.focus({ preventScroll: true });
}

function navigate(next, replace = false) {
  cancelTaste?.();
  clearTimeout(pollTimer);
  clearInterval(generationTimer);
  topicDraft = undefined;
  if (next === 'landing') next = firstStep;
  if (next === 'results') next = 'checkout';
  if (next === 'frustrations' || next === 'outcome') next = 'taste';
  if (!state.locked && funnel.includes(next)) {
    if (!profile.goal) next = firstStep;
    else if (next !== firstStep && (!profile.topics.length || profile.topics.length > INITIAL_TOPIC_LIMIT)) next = 'topics';
  }
  const showSample =
    next === firstStep && replace && (location.hash === '#sample' || location.pathname === '/sample');
  const focusGoals =
    next === firstStep && (screen === 'topics' || (replace && location.hash === '#motivation'));
  let route = routes[next] || '/start';
  if (showSample) route = '/#sample';
  if (focusGoals) route = '/#motivation';
  if (next === 'pricing' && location.pathname === '/pricing') route += location.search;
  history[replace ? 'replaceState' : 'pushState']({ screen: next }, '', route);
  screen = next;
  opened = Date.now();
  pages[next]();
  if (funnel.includes(next)) updateProgress();
  if (showSample) app.querySelector('#sample')?.scrollIntoView();
  else if (focusGoals) showGoals();
  else window.scrollTo({ top: 0, behavior: 'instant' });
  if (next !== firstStep) {
    const heading = app.querySelector('h1');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }
  eventStep('page_viewed');
  if (next === 'confirmation') track('cancellation_confirmation_viewed');
  if (next === firstStep || (next === 'topics' && adMode)) eventStep('funnel_viewed');
  if (funnel.includes(screen)) eventStep('funnel_step_viewed');
  if (next === 'checkout') {
    track('preview_viewed', { preview_id: state.preview.id });
    track('offer_viewed', { billing: checkoutBilling });
  }
}

function resume() {
  if (location.pathname === '/terms') return 'terms';
  if (location.pathname === '/pricing') return 'pricing';
  if (location.pathname === '/privacy') return 'privacy';
  if (location.pathname === '/subscription/confirmation') return 'confirmation';
  if (state.library) return 'activation';
  if (location.pathname === '/login') return 'login';
  if (state.locked) return state.step === 'results' ? 'checkout' : state.step;
  if (state.legacy || ['/', '/sample'].includes(location.pathname)) return firstStep;
  if (location.pathname === '/today') return 'login';
  return state.step === 'results' ? 'checkout' : state.step;
}

function refreshSources(previous, sources, label) {
  if (JSON.stringify(previous) === JSON.stringify(sources)) return;
  const container = app.querySelector('.research-sources');
  const expanded = container.querySelector('details')?.open;
  container.innerHTML = sourceList(sources, label);
  if (expanded && sources?.length) container.querySelector('details').open = true;
}

async function refreshPreview() {
  try {
    const next = await api('/api/session');
    if (screen !== 'generate') return;
    refreshSources(state.preview?.sources, next.preview?.sources, 'Research sources');
    apply(next);
    if (next.preview?.status === 'failed' || !next.preview) return navigate(state.step, true);
    showError('');
    updateGeneration();
    if (screen === 'generate') pollTimer = setTimeout(refreshPreview, 2000);
  } catch {
    if (screen !== 'generate') return;
    showError('Connection interrupted. Checking again shortly…');
    pollTimer = setTimeout(refreshPreview, 3000);
  }
}

function handleError(problem) {
  if (problem.state) {
    clearTimeout(saveTimer);
    apply(problem.state);
    navigate(state.step, true);
    if (state.locked) return;
  }
  showError(problem.message);
}

function saveDraft() {
  clearTimeout(saveTimer);
  if (saving || state.locked || state.legacy) return;
  if (screen === 'email' && profile.email && !isValidEmail(profile.email)) return;
  saveTimer = setTimeout(() => {
    const step = screen;
    const draft = structuredClone(profile);
    pendingSave = pendingSave
      .then(async () => {
        if (state.locked || screen !== step) return;
        state = await saveProfile(draft, step === firstStep ? state.step : step);
        if (step !== 'tasteTest' && !state.profile.concepts.length) profile.concepts = [];
      })
      .catch(handleError);
  }, 250);
}

function updateContinue() {
  const disabled = !canContinue();
  app.querySelectorAll('[data-act="next"]').forEach((btn) => {
    btn.disabled = disabled;
  });
}

function rerenderSwitcher() {
  const existing = app.querySelector('#sample');
  if (!existing) return;
  existing.querySelectorAll('audio').forEach((a) => a.pause());
  const preview = existing.querySelector('[data-switcher-preview]');
  if (!preview) {
    existing.outerHTML = sampleSwitcher(switcherGoal, switcherStyle);
    return;
  }
  const { goal, style } = resolveSwitcher(switcherGoal, switcherStyle);
  existing.querySelectorAll('[data-act="switch-goal"]').forEach((btn) => {
    btn.setAttribute('aria-selected', String(btn.dataset.value === goal));
  });
  existing.querySelectorAll('[data-act="switch-style"]').forEach((btn) => {
    btn.setAttribute('aria-selected', String(btn.dataset.value === style));
  });
  const buildButton = existing.querySelector('[data-act="build-like-this"]');
  if (buildButton) {
    buildButton.dataset.goal = goal;
    buildButton.dataset.style = style;
  }
  const episode = preview.querySelector('[data-switcher-episode]');
  if (episode && preview.dataset.goal === goal) {
    episode.querySelectorAll('audio').forEach((audio) => {
      audio.pause();
      audio.currentTime = 0;
    });
    episode.innerHTML = switcherEpisode(goal, style);
    // The show identity stays mounted when only the presentation changes.
  } else {
    preview.innerHTML = switcherPreview(goal, style);
    preview.dataset.goal = goal;
    preview.classList.remove('switcher-enter');
    void preview.offsetWidth;
    preview.classList.add('switcher-enter');
  }
  showError('', existing);
}

function choose(element) {
  const { group, value } = element.dataset;
  const selected = group === 'topics' && topicDraft ? topicDraft : profile[group];
  const limit = topicDraft ? LIBRARY_TOPIC_LIMIT : limits[group];
  const scope = element.closest('dialog') || app;
  if (group === 'frustrations') {
    profile.frustrations = selected.includes(value) ? [] : [value];
    scope.querySelectorAll('[data-group="frustrations"]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(profile.frustrations.includes(btn.dataset.value)));
    });
  } else if (Array.isArray(selected)) {
    const index = selected.indexOf(value);
    if (index !== -1) selected.splice(index, 1);
    else if (selected.length < limit) selected.push(value);
    else {
      showError(`Choose up to ${limit} ${group}.`, scope);
      return;
    }
    element.setAttribute('aria-pressed', String(index === -1));
    if (group === 'topics') {
      scope.querySelector('.topic-count').textContent = `${selected.length} of ${limit} selected`;
      scope.querySelectorAll('[data-group="topics"]').forEach(btn => {
        btn.setAttribute('aria-pressed', String(selected.includes(btn.dataset.value)));
      });
    }
    if (group === 'concepts')
      scope.querySelector('.concept-count').textContent = `${selected.length} of ${limit} selected`;
  } else {
    app.querySelector(`[data-group="${group}"][aria-pressed="true"]`)?.setAttribute('aria-pressed', 'false');
    element.setAttribute('aria-pressed', 'true');
    profile[group] = group === 'duration' ? Number(value) : value;
    if (group === 'routine') {
      const routine = ROUTINES.find((item) => item.id === value);
      const timeInput = app.querySelector('#time');
      if (routine && timeInput) {
        profile.time = routine.time;
        timeInput.disabled = false;
        timeInput.value = routine.time;
      }
    }
  }
  if (group === 'topics' && topicDraft) {
    showError('', scope);
    scope.querySelector('[data-act="save-topics"]').disabled = !selected.length;
    return;
  }
  showError(group === 'topics' && selected.length > limit ? 'Keep up to three topics to continue.' : '');
  if (screen === 'schedule') app.querySelector('#schedule-hint').textContent = scheduleHint();
  updateContinue();
  saveDraft();

  // Auto-advance single-select steps
  if (screen === 'motivation' && group === 'goal') {
    switcherGoal = value;
    void transition('next');
  }
}

async function buildLikeThis(goal, style) {
  if (saving) return;
  saving = true;
  clearTimeout(saveTimer);
  try {
    await pendingSave;
    if (!state.started) {
      state = await api('/api/start', {});
      track('funnel_started');
    }
    profile.goal = goal;
    profile.style = style;
    const saved = await saveProfile(profile, 'topics');
    apply(saved);
    navigate('topics');
  } catch (problem) {
    handleError(problem);
  } finally {
    saving = false;
  }
}

function toggleClipAudio(clipId, btn) {
  const targetAudio = app.querySelector(`audio[data-clip-audio="${clipId}"]`);
  if (!targetAudio) return;
  const isPlaying = !targetAudio.paused;
  app.querySelectorAll('.clip-audio').forEach((audio) => {
    audio.pause();
    audio.currentTime = 0;
  });
  app.querySelectorAll('[data-act="clip-toggle"]').forEach((buttonEl) => {
    buttonEl.setAttribute('aria-pressed', 'false');
    buttonEl.textContent = 'Unmute clip';
  });
  if (!isPlaying) {
    btn.setAttribute('aria-pressed', 'true');
    btn.textContent = 'Mute clip';
    void targetAudio.play().catch(() => {
      btn.setAttribute('aria-pressed', 'false');
      btn.textContent = 'Unmute clip';
    });
    targetAudio.onended = () => {
      btn.setAttribute('aria-pressed', 'false');
      btn.textContent = 'Unmute clip';
    };
  }
}

async function transition(action) {
  if (saving) return;
  if (action === 'start' && screen === firstStep && !hasProgress()) return showGoals();
  const destination = ['next', 'back'].includes(action)
    ? funnel[funnel.indexOf(screen) + (action === 'back' ? -1 : 1)] : null;
  // Render ordinary questionnaire steps immediately and serialize their saves.
  // Generation and concept selection still wait for the server's response.
  const quickSteps = funnel.slice(0, funnel.indexOf('tasteTest'));
  if ((state.started || screen === firstStep) && !state.locked && quickSteps.includes(screen) &&
      quickSteps.includes(destination) && (action === 'back' || canContinue())) {
    clearTimeout(saveTimer);
    const from = screen;
    const draft = structuredClone(profile);
    const version = navigationSaveVersion;
    eventStep(action === 'back' ? 'funnel_step_back' : 'funnel_step_completed');
    pendingSave = pendingSave.then(async () => {
      if (version !== navigationSaveVersion) return;
      state = await saveProfile(draft, destination);
      if (from === firstStep && destination === 'topics') track('funnel_started');
    }).catch((problem) => {
      if (version !== navigationSaveVersion) return;
      navigationSaveVersion++;
      clearTimeout(saveTimer);
      if (problem.state) {
        handleError(problem);
      } else {
        navigate(from, true);
        showError(problem.message || 'Could not save your choices. Please try again.');
      }
    });
    navigate(destination);
    return;
  }
  const startingScreen = screen;
  const generateButton = screen === 'email' && action === 'next' && app.querySelector('[data-act="next"]');
  if (generateButton) {
    generateButton.disabled = true;
    generateButton.textContent = 'Saving your coaching plan…';
  }
  saving = true;
  clearTimeout(saveTimer);
  const form = app.querySelector('#login-form');
  const submit = form?.querySelector('button');
  if (submit) submit.disabled = true;
  try {
    await pendingSave;
    if (screen !== startingScreen) return;
    if (action === 'start') {
      if (screen === firstStep && profile.goal !== state.profile.goal) {
        state = await saveProfile(profile, state.step);
      }
      const started = state.started;
      apply(await api('/api/start', {}));
      track(started ? 'funnel_resume' : 'funnel_started');
      if (!state.locked && (!profile.goal || state.step === firstStep)) {
        navigate(firstStep);
        showGoals();
      } else navigate(state.step);
    } else if (action === 'next' || action === 'back') {
      if (state.locked || (action === 'next' && !canContinue())) return;
      const next = funnel[funnel.indexOf(screen) + (action === 'back' ? -1 : 1)];
      if (next === 'generate') {
        eventStep('funnel_step_completed');
        eventStep('funnel_completed');
        apply(await api('/api/preview', { profile, revision: state.revision, followups }));
        navigate('generate');
      } else {
        const result = await saveProfile(profile, next);
        eventStep(action === 'back' ? 'funnel_step_back' : 'funnel_step_completed');
        apply(result);
        navigate(state.step);
      }
    } else if (action === 'retry') {
      apply(await api('/api/preview', {}));
      navigate(state.step, true);
    } else if (action === 'edit-answers' || action === 'restore-offer') {
      apply(await api('/api/offer/edit', { revision: state.revision, restore: action === 'restore-offer' }));
      adMode = false;
      navigate(state.step, true);
    } else if (action === 'checkout') {
      apply(await api('/api/offer', {}));
      navigate(state.step);
    } else if (action === 'gift') {
      await api('/api/gift', {});
      app.querySelector('#gift-status').textContent = 'Check ' + profile.email + ' for your activation link.';
    } else if (action === 'pay') {
      if (state.offer.mobileTest) return testCheckout();
      track('checkout_started', { billing: checkoutBilling });
      const result = await api('/api/checkout', { billing: checkoutBilling, revision: state.revision });
      if (!result.url) throw Error('Checkout could not load. Please try again.');
      return location.assign(result.url);
    } else if (action === 'cancel-test') {
      app.querySelector('.back').dataset.act = 'back';
      navigate('checkout', true);
    } else if (action === 'confirm-test' && state.offer.mobileTest) {
      track('checkout_started', { billing: checkoutBilling });
      const { url } = await api('/api/checkout', { billing: checkoutBilling, hosted: true });
      location.assign(url);
    } else if (action === 'send-code' || action === 'resend') {
      const email = state.paymentEmail || loginEmail || form.elements.email.value;
      const result = await api('/api/login/request', { email });
      testCode = result.testCode;
      loginEmail = email;
      navigate('login', true);
    } else if (action === 'verify') {
      apply(await api('/api/login/verify', { email: loginEmail, code: form.elements.code.value }));
      loginEmail = undefined;
      testCode = undefined;
      navigate(state.step, true);
    } else if (action === 'logout') {
      await api('/api/logout', {});
      location.replace('/');
    } else if (action === 'billing') {
      if (state.offer.mobileTest) return showError('Test subscription · No charges or automatic renewals.');
      const { url } = await api('/api/billing', {});
      location.assign(url);
    } else if (action === 'annual-upgrade') {
      const { url } = await api('/api/billing/annual', {});
      location.assign(url);
    } else if (action === 'cancel-subscription') {
      if (state.offer.mobileTest) return showError('Test subscription · No charges or automatic renewals.');
      const { url } = await api('/api/billing/cancel', {});
      location.assign(url);
    } else if (action === 'retry-episode') {
      apply(await api('/api/episodes/retry', {}));
      navigate('activation', true);
    }
  } catch (problem) {
    if (action === 'next' && problem.status === 400) eventStep('funnel_validation_failed');
    handleError(problem);
  } finally {
    saving = false;
    if (submit) submit.disabled = false;
    if (generateButton?.isConnected) {
      generateButton.textContent = 'Build my custom session →';
      updateContinue();
    }
  }
}

app.addEventListener('click', async (event) => {
  const element = event.target.closest('[data-act]');
  if (!element) return;
  event.preventDefault();
  if (saving) return;
  const { act, value } = element.dataset;
  if (['start', 'next', 'checkout', 'sample', 'retry', 'build-like-this', 'pay', 'edit-answers', 'transcript'].includes(act)) {
    track('cta_activated', { cta_id: act, step_id: screen });
  }
  if (act === 'choose') return choose(element);
  if (act === 'transcript') return openTranscript(element, api);
  if (act === 'starter') {
    const input = app.querySelector('#focus-prompt');
    input.value = element.textContent;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  if (act === 'switch-goal') {
    switcherGoal = value;
    rerenderSwitcher();
    return;
  }
  if (act === 'sample-episode') {
    const sample = element.closest('#sample');
    const audio = sample?.querySelector('audio');
    if (!audio) return;
    if (audio.paused) await audio.play().catch(() => console.error('Unable to play this episode. Please try again.', sample));
    else audio.pause();
    return;
  }
  if (act === 'switch-style') {
    switcherStyle = value;
    rerenderSwitcher();
    return;
  }
  if (act === 'build-like-this') {
    return buildLikeThis(element.dataset.goal, element.dataset.style);
  }
  if (act === 'clip-toggle') {
    return toggleClipAudio(value, element);
  }
/* Restore with the messaging controls.
  if (act === 'verify-sms') {
    const status = app.querySelector('#recovery-status');
    const code = app.querySelector('#recovery-code');
    const phone = app.querySelector('#recovery-phone');
    if (!isValidEmail(profile.email) || !app.querySelector('#recovery-consent').checked) {
      status.textContent = 'Enter your email and agree to text reminders first.';
      return;
    }
    element.disabled = true;
    try {
      clearTimeout(saveTimer);
      await pendingSave;
      state = await saveProfile(profile, 'email');
      const result = await api('/api/recovery-sms', {
        phone: phone.value.replace(/[ .()-]/g, ''), code: code.value, consent: true,
      });
      if (result.verified) {
        state.smsVerified = true;
        status.textContent = 'Text reminders are on. Reply STOP to opt out.';
        element.hidden = true;
        code.parentElement.hidden = true;
        phone.readOnly = true;
      } else {
        code.parentElement.hidden = false;
        element.textContent = 'Verify number';
        status.textContent = 'Enter the code we sent.';
        code.focus();
      }
    } catch (problem) {
      status.textContent = problem.message;
    } finally {
      element.disabled = false;
    }
    return;
  }
  if (act === 'alert-channel') {
    if (profile.alertChannel === value) return;
    profile.alertChannel = value === 'whatsapp' ? 'whatsapp' : 'sms';
    app.querySelector('#alert-method').textContent = value === 'sms' ? 'SMS' : 'WhatsApp';
    app.querySelector('#alert-consent').checked = false;
    updatePhone();
    app.querySelectorAll('[data-act="alert-channel"]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.value === profile.alertChannel));
    });
    saveDraft();
    return;
  }
*/
  if (act === 'checkout-plan') {
    if (checkoutBilling === value) return;
    clearPaymentForm();
    checkoutBilling = value;
    const p = pricingBreakdown();
    const label = p.monthly ? 'Monthly' : 'Annual';
    app.querySelectorAll('[data-act="checkout-plan"]').forEach(card =>
      card.setAttribute('aria-pressed', String(card === element)));
    app.querySelector('[data-plan-label]').textContent = label + ' plan';
    app.querySelector('[data-coach-label]').textContent = label + ' coach';
    app.querySelectorAll('[data-plan-price]').forEach(node => node.textContent = formatMoney(p.totalCents) + p.suffix);
    app.querySelectorAll('[data-plan-total]').forEach(node => node.textContent = formatMoney(p.totalCents));
    app.querySelector('[data-plan-renewal]').textContent = '(' + (p.monthly ? 'renews monthly' : 'renews in 12 months') + ' · cancel anytime)';
    app.querySelector('[data-act="pay"]').textContent = checkoutButtonLabel(p);
    return;
  }
  if (act === 'gift-return') {
    try {
      apply(await api('/api/session'));
      navigate(state.step, true);
    } catch (problem) { handleError(problem); }
    return;
  }
  if (act === 'gift-subscribe') {
    try {
      apply(await api('/api/gift/subscribe', {}));
      state.canReturnToGift = true;
      navigate('checkout');
    } catch (problem) { handleError(problem); }
    return;
  }
  if (act === 'share-clip') return shareClip(value);
  if (act === 'share-episode') return shareEpisodeOnce(element, value);
  if (act === 'close-share') return element.closest('dialog').close();
  if (act === 'publish-clip') return publishClip(element);
  if (act === 'edit-topics') return editTopics();
  if (act === 'cancellation-reason') return selectCancellationReason(element);
  if (act === 'cancel-topics') return element.closest('dialog').close();
  if (act === 'save-topics') return saveTopics();
  if (act === 'sample') {
    track('proof_viewed', { proof_id: 'landing-sample' });
    const sample = app.querySelector('#sample');
    const audio = sample?.querySelector('audio');
    sample?.scrollIntoView({ block: 'start' });
    showError('', sample || app);
    if (audio) {
      await audio.play().catch(() => console.error('Unable to play this episode. Please try again.', sample));
    }
    return;
  }
  if (act === 'login') return navigate('login');
  if (act === 'play') {
    if (state.library && value !== app.querySelector('audio.tracked-audio')?.dataset.mediaId) {
      selectedEpisode = value;
      navigate('activation', true);
      app.querySelector('.listening .player')?.scrollIntoView({ block: 'nearest' });
    }
    const audio = element.closest('.offer-preview')?.querySelector('audio') || app.querySelector('audio.tracked-audio');
    if (!audio) return;
    if (audio.paused)
      await audio.play().catch(() => console.error('Unable to play this episode. Please try again.'));
    else audio.pause();
    return;
  }
  if (act === 'feedback') {
    const id = app.querySelector('.listening audio').dataset.mediaId;
    try {
      const updated = await api('/api/feedback', { id, value });
      const current = state.library.episodes.find((ep) => ep.id === id);
      Object.assign(current, updated);
      if (updated.advocacy) state.library.advocacy = updated.advocacy;
      refreshGiftCard();
      app.querySelectorAll('[data-act=feedback]').forEach((btn) => {
        const active = btn.dataset.value === 'save' ? updated.saved : updated.feedback === btn.dataset.value;
        btn.setAttribute('aria-pressed', String(active));
      });
      if (value === 'save') {
        element.querySelector('span').textContent = updated.saved ? 'Saved' : 'Save';
        const saved = state.library.episodes.filter((ep) => ep.saved);
        const section = app.querySelector('[aria-label="Saved sessions"]');
        section?.remove();
        if (saved.length) {
          const list = episodeList(
            { cover: state.library.show.cover, episodes: saved },
            'Saved sessions',
            id,
          );
          app.querySelector('.show-card').insertAdjacentHTML('afterend', list);
        }
      }
    } catch (problem) {
      handleError(problem);
    }
    return;
  }
  if (act === 'home') {
    adMode = false;
    const next = state.locked ? state.step : firstStep;
    if (screen !== next) navigate(next);
    return;
  }
  if (act === 'privacy') return navigate('privacy');

  if (act === 'delete') {
    if (!confirm('Delete your saved show and session data?')) return;
    try {
      await api('/api/delete', {});
      location.replace('/');
    } catch (problem) {
      handleError(problem);
    }
    return;
  }
  await transition(act);
});

app.addEventListener('focusin', (event) => {
  if (event.target.id !== 'topic-search') return;
  event.target.closest('.topic-picker').dataset.expanded = 'true';
  filterTopics();
});

app.addEventListener('input', (event) => {
  const { id, value } = event.target;
  if (id === 'followups') {
    followups = event.target.checked;
    saveDraft();
  } else if (id === 'topic-search') {
    topicQuery = value;
    event.target.closest('.topic-picker').dataset.expanded = String(!!value || !!topicDraft);
    filterTopics();
  } else if (id === 'time') {
    profile.time = value;
    app.querySelector('#schedule-hint').textContent = scheduleHint();
    updateContinue();
    saveDraft();
  } else if (id === 'listener-name') {
    profile.listenerName = value;
    saveDraft();
  } else if (id === 'focus-prompt') {
    profile.focusPrompt = value;
    app.querySelectorAll('[data-act="starter"]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.textContent === value));
    });
    const count = value.trim().length;
    const remaining = Math.max(0, PROMPT_MIN_LENGTH - count);
    const counter = app.querySelector('#prompt-counter');
    if (counter) {
      counter.classList.toggle('counter-ready', remaining === 0);
      counter.textContent =
        remaining === 0
          ? `${count} characters · Ready ✓`
          : `${count} / ${PROMPT_MIN_LENGTH} min characters (${remaining} more)`;
    }
    updateContinue();
    saveDraft();
  } else if (id === 'lead-email') {
    profile.email = value.trim();
    updateContinue();
    saveDraft();
  /* Restore with the daily alert controls.
  } else if (id === 'alert-phone' || id === 'alert-consent') {
    if (id === 'alert-phone') app.querySelector('#alert-consent').checked = false;
    updatePhone();
  */
  }
});

/* Restore with the daily alert controls.
function updatePhone() {
  phoneDraft = app.querySelector('#alert-phone').value.trim();
  validPhone = isValidPhone(phoneDraft);
  alertConsent = app.querySelector('#alert-consent').checked;
  profile.alertPhone = validPhone && alertConsent ? phoneDraft : '';
  profile.alertConsent = !!profile.alertPhone;
  app.querySelector('#phone-hint').textContent = !phoneDraft ? '' : !validPhone
    ? 'Enter a valid mobile number or clear the field.'
    : alertConsent ? '' : 'Confirm your consent or clear the number to continue.';
  updateContinue();
  saveDraft();
}

*/
app.addEventListener('change', async (event) => {
  const field = event.target;
  if (field.hasAttribute('data-publication')) {
    try {
      state.library.testimonial = await api('/api/testimonial/publication', { publish: field.checked });
    } catch (problem) {
      field.checked = state.library.testimonial.published;
      handleError(problem);
    }
  }
  if (field.dataset.advocate) {
    const perks = state.library.advocacy.perks;
    const values = { voice: perks.voice, format: perks.format, [field.dataset.advocate]: field.checked };
    try {
      const updated = await api('/api/advocate/preferences', values);
      state.library.advocacy = { ...state.library.advocacy, ...updated };
    } catch (problem) {
      field.checked = perks[field.dataset.advocate];
      handleError(problem);
    }
  }
  if (field.id === 'analytics-consent') {
    const previous = state.consent;
    field.disabled = true;
    if (!field.checked) state.consent = false;
    try {
      state.consent = (await api('/api/consent', { enabled: field.checked })).consent;
    } catch (problem) {
      state.consent = field.checked = previous;
      handleError(problem);
    } finally {
      field.disabled = false;
    }
  }
});

app.addEventListener('submit', (event) => {
  if (event.target.id === 'rename-show') {
    event.preventDefault();
    const form = event.target;
    const submit = form.querySelector('button');
    const status = form.querySelector('[role="status"]');
    submit.disabled = true;
    api('/api/show/name', { name: form.elements.title.value })
      .then(({ name }) => {
        state.library.show.name = name;
        if (state.preview?.content) state.preview.content.name = name;
        form.elements.title.value = name;
        app.querySelector('.listener .show-card .show-identity .heading').textContent = name;
        status.textContent = 'Title saved.';
      })
      .catch(error => { status.textContent = error.message; })
      .finally(() => { submit.disabled = false; });
    return;
  }
  if (event.target.id === 'gift-pass-form') {
    event.preventDefault();
    const form = event.target;
    const buttons = form.querySelectorAll('button');
    buttons.forEach(button => button.disabled = true);
    api('/api/gift-pass', { months: Number(event.submitter?.value), email: form.elements.email.value })
      .then(({ url }) => location.assign(url))
      .catch(error => {
        showError(error.message, form);
        buttons.forEach(button => button.disabled = false);
      });
    return;
  }
  if (event.target.id === 'cancellation-note-form') {
    event.preventDefault();
    void sendCancellationNote(event.target);
    return;
  }
  if (event.target.id !== 'login-form') return;
  event.preventDefault();
  void transition(loginEmail ? 'verify' : 'send-code');
});

window.addEventListener('popstate', async () => {
  if (location.pathname === '/pricing') return navigate('pricing', true);
  if (state.locked) {
    const next = location.pathname === '/privacy'
      ? 'privacy'
      : location.pathname === '/subscription/confirmation'
        ? 'confirmation'
        : state.step;
    if (screen !== next) navigate(next, true);
    else history.replaceState({ screen }, '', routes[screen]);
    return;
  }
  clearTimeout(saveTimer);
  await pendingSave;
  const target = history.state?.screen === 'frustrations' ? 'taste' : history.state?.screen || firstStep;
  if (['landing', 'privacy', 'login'].includes(target) || (target === firstStep && !state.started)) {
    navigate(target, true);
  } else if (funnel.includes(target) && funnel.indexOf(target) < funnel.indexOf('generate')) {
    try {
      apply(await saveProfile(profile, target));
      navigate(state.step, true);
    } catch (problem) {
      handleError(problem);
    }
  }
});

async function openSession() {
  try {
    if (location.pathname === '/checkout/return') {
      const id = new URLSearchParams(location.search).get('session_id');
      try {
        apply(await api('/api/checkout/confirm', { id }));
        return navigate(state.step, true);
      } catch (problem) {
        apply(await api('/api/session'));
        navigate(state.locked ? state.step : 'login', true);
        showError(problem.message);
        return;
      }
    }
    if (location.pathname === '/subscription/confirmation') {
      try {
        apply(await api('/api/cancellation/confirmation', {}));
        return navigate('confirmation', true);
      } catch (problem) {
        apply(await api('/api/session'));
        if (problem.status === 409 && state.library) return navigate('activation', true);
        navigate('login', true);
        showError(problem.message);
        return;
      }
    }
    const params = new URLSearchParams(location.search);
    const goalParam = resolveGoalParam(params.get('goal'));
    const styleParam = STYLES.some((s) => s.id === params.get('style')) ? params.get('style') : '';

    apply(await api('/api/session' + location.search));

    // Paid-ad stripped entry: /start?goal=skill pre-selects goal and auto-skips to Topics
    const campaign = params.get('utm_campaign');
    const campaignTopic = goalParam === 'career' && (Object.hasOwn(launchSamples, campaign)
      ? launchSamples[campaign]
      : campaign === 'deadlines' && { topic: 'management', prompt: 'How do we spot conflicting deadlines before our next product launch?' });
    if (location.pathname === '/start' && goalParam && !state.locked && !state.library &&
        !(campaignTopic && state.started)) {
      adMode = true;
      if (!state.started) {
        state = await api('/api/start', {});
        track('funnel_started');
        if (campaignTopic && !profile.topics.length) {
          profile.topics = [campaignTopic.topic];
          profile.duration = campaign === 'deadlines' ? 10 : 5;
          profile.focusPrompt = campaignTopic.prompt;
        }
      }
      profile.goal = goalParam;
      switcherGoal = goalParam;
      if (styleParam) {
        profile.style = styleParam;
        switcherStyle = styleParam;
      }
      apply(await saveProfile(profile, 'topics'));
      return navigate('topics', true);
    }

    const requested = params.get('episode');
    if (requested && state.library?.episodes.some(ep => ep.id === requested && ep.audio)) {
      selectedEpisode = requested;
    }
    navigate(resume(), true);
    const advocacy = state.library?.advocacy;
    if (params.get('share') === '1' && advocacy?.eligible && advocacy.used < advocacy.limit) {
      const useful = state.library.episodes.find(ep => ep.id === requested && ep.feedback === 'more') ||
        state.library.episodes.find(ep => ep.feedback === 'more');
      if (useful) void shareClip(useful.id);
    }
    if (requested && selectedEpisode === requested && !params.has('share')) {
      const audio = app.querySelector('.tracked-audio');
      if (audio) void audio.play().catch(() => audio.focus());
    }
  } catch (error) {
    console.error('Could not open PodForMe', error);
    app.innerHTML = `<main class="body loading">
      <p>Unable to open PodForMe. Your saved answers are still available.</p>
      <button type="button" class="button">Try again</button>
    </main>`;
    app.querySelector('button').addEventListener('click', () => {
      app.innerHTML = '<main class="body loading">Opening PodForMe…</main>';
      void openSession();
    });
  }
}

window.addEventListener('pageshow', (event) => {
  if (event.persisted) void openSession();
});
void openSession();
