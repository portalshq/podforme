import {
  artwork,
  bindOfferPreview,
  esc,
  episodeList,
  GOAL_REVIEWS,
  listenerClipsSection,
  offerPreview,
  resolveSwitcher,
  SAMPLE_MATRIX,
  sampleSwitcher,
  showCard,
  switcherPreview,
} from './episodes.js';
import { listener, topicLabels } from './listener.js';
import { icons } from './icons.js';
import {
  FUNNEL_STEPS as funnel,
  PROGRESS_STEPS,
  PROMPT_MIN_LENGTH,
  PROMPT_MAX_LENGTH,
  DEFAULT_PROFILE,
  INITIAL_TOPIC_LIMIT,
  LIBRARY_TOPIC_LIMIT,
  deviceTimeZone,
  isValidEmail,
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
const firstStep = funnel[0];
const routes = {
  motivation: '/',
  generate: '/preview',
  results: '/offer',
  checkout: '/offer',
  activation: '/today',
  login: '/login',
  privacy: '/privacy',
};
const topicsCatalog = TOPICS;

const limits = { topics: INITIAL_TOPIC_LIMIT, frustrations: 4 };
const mediaMilestones = new Set();

let state;
let profile;
let screen;
let opened;
let saving = false;
let saveTimer;
let autoAdvanceTimer;
let pendingSave = Promise.resolve();
let pollTimer;
let topicQuery = '';
let topicDraft;
let selectedEpisode;
let loginEmail;
let testCode;
let generationStart;
let generationStep = 0;
let demoGeneration = false;
let adMode = false;
let switcherGoal = 'decide';
let switcherStyle = 'clear';
let stylePreFilled = false;
let tasteTouched = new Set();
let billingCycle = 'annual';
let selectedAddons = { transcripts: false, weekend: false };

const REGION_CURRENCIES = {
  GB: { currency: 'GBP', rate: 0.8 },
  CA: { currency: 'CAD', rate: 1.35 },
  AU: { currency: 'AUD', rate: 1.5 },
  NZ: { currency: 'NZD', rate: 1.65 },
  DE: { currency: 'EUR', rate: 0.9 },
  FR: { currency: 'EUR', rate: 0.9 },
  ES: { currency: 'EUR', rate: 0.9 },
  IT: { currency: 'EUR', rate: 0.9 },
  NL: { currency: 'EUR', rate: 0.9 },
  IE: { currency: 'EUR', rate: 0.9 },
  PT: { currency: 'EUR', rate: 0.9 },
  AT: { currency: 'EUR', rate: 0.9 },
  BE: { currency: 'EUR', rate: 0.9 },
  FI: { currency: 'EUR', rate: 0.9 },
};

function detectRegionPricing() {
  const locale = navigator.language || Intl.DateTimeFormat().resolvedOptions().locale || 'en-US';
  const region = locale.split('-')[1]?.toUpperCase() || 'US';
  const entry = REGION_CURRENCIES[region] || { currency: 'USD', rate: 1 };
  return { locale, ...entry };
}

const regionPricing = detectRegionPricing();

function formatMoney(usdCents, exact = false) {
  const amount = exact
    ? (usdCents * regionPricing.rate) / 100
    : Math.round((usdCents * regionPricing.rate) / 100);
  const hasFraction = Math.abs(amount - Math.round(amount)) > 0.001;
  return new Intl.NumberFormat(regionPricing.locale, {
    style: 'currency',
    currency: regionPricing.currency,
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  }).format(amount);
}

function formatClock(time24) {
  if (!time24 || !/^\d{2}:\d{2}$/.test(time24)) return '7:00 AM';
  const [hours, minutes] = time24.split(':').map(Number);
  const period = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 || 12;
  return `${hour12}:${String(minutes).padStart(2, '0')} ${period}`;
}

async function api(path, payload) {
  const response = await fetch(
    path,
    payload === undefined
      ? {}
      : {
          method: 'POST',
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
  profile = { ...DEFAULT_PROFILE, ...structuredClone(next.profile) };
  if (!state.locked) profile.timezone = deviceTimeZone(profile.timezone);
}

async function saveProfile(draft, step) {
  const storedStep = state.editableSteps?.includes(step) ? step : state.editableSteps?.at(-1) || 'motivation';
  const saved = await api('/api/profile', { profile: draft, step: storedStep, revision: state.revision });
  return { ...saved, step };
}

function track(name, properties = {}) {
  if (state?.consent) void api('/api/event', { name, ...properties }).catch(() => {});
}

function eventStep(name) {
  track(name, { step_id: screen, elapsed_ms: Math.min(86400000, Math.max(0, Date.now() - opened)) });
}

function button(label, action, cls = 'button', disabled = false) {
  return `<button type="button" class="body ${cls}" data-act="${action}" ${disabled ? 'disabled' : ''}>${label}</button>`;
}

function logo() {
  return `<a class="heading logo" href="/" data-act="home" aria-label="PodForMe home">
    <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>podforme.
  </a>`;
}

function hasProgress() {
  return state.locked || (state.started && !['landing', firstStep].includes(state.step) && !!profile.goal);
}

function header() {
  if (adMode) {
    return `<header class="container header header-stripped">${logo()}</header>`;
  }
  return `<header class="container header">${logo()}<nav>
    <a class="body link-button" data-act="privacy" href="/privacy">Privacy</a>
    ${!state.library ? button('Sign in', 'login', 'link-button') : ''}
    ${state.library ? button('My show', 'home', 'button small') : button(hasProgress() ? 'Resume my show' : 'Create my show', 'start', 'button small')}
  </nav></header>`;
}

function footer() {
  return `<footer class="container footer body"><span>© 2026 PodForMe · A Portals product</span>
    ${button('Privacy and data', 'privacy', 'link-button')}
  </footer>`;
}

function icon(id) {
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">${icons[id]}</svg>`;
}

function landing() {
  const cta = hasProgress() ? 'Resume my show' : 'Create my show';
  app.innerHTML = `${header()}
    <main class="container">
      <section class="hero">
      <div class="hero-image">
        <img src="/media/listener.webp" width="900" height="1125" fetchpriority="high" alt="A listener wearing headphones on a sunlit city street">
      </div>
        <div class="hero-copy">
          <h1 class="heading">Start 2027 with something better to listen to.</h1>
          <p class="body">A <em>personal audio podcast</em> made for the way you think. Discover useful ideas, master skills and enjoy stories chosen for you.</p>
          <div class="hero-actions">
            ${button(cta, 'start')}
            ${button('Hear a sample', 'sample', 'button secondary')}
            <p class="body note">Free personalized preview · Flat transparent pricing · No card required</p>
          </div>
        </div>
      </section>
      ${sampleSwitcher(switcherGoal, switcherStyle)}
      ${motivation()}
      <section class="proof-grid" aria-label="PodForMe benefits">
        <div><h2 class="heading">${icon('learn')}Learn what matters</h2><p class="body">Choose the subjects and skills you want to focus on this year.</p></div>
        <div><h2 class="heading">${icon('fit')}Fit it to your day</h2><p class="body">Pick a length that fits your commute, walk or lunch break.</p></div>
        <div><h2 class="heading">${icon('better')}Get better every day</h2><p class="body">Tell us what helped you learn and what you want to hear next.</p></div>
      </section>
      ${listenerClipsSection()}
      <section class="bottom-cta">
        <div><h2 class="heading">Make 2027 extraordinary.</h2><p class="body">Choose what you want to learn, then hear a show designed around it.</p></div>
        ${button(cta, 'start')}
      </section>
    </main>${footer()}`;
}

function stepProgress() {
  return `<div class="step-progress">
    <div class="body progress-label"><span></span><span></span></div>
    <div class="progress-track" role="progressbar" aria-label="Show setup" aria-valuemin="0" aria-valuemax="${PROGRESS_STEPS.length}"><span></span></div>
  </div>`;
}

function frame(content, bottom = '', intro = '') {
  if (!app.querySelector('.funnel-shell')) {
    app.innerHTML = `<div class="funnel-shell">
      <header class="funnel-head">
        <div class="funnel-bar">
          ${button('Back', 'back', 'back')}
          ${stepProgress()}
          ${logo()}
        </div>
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
  app.querySelector('main').innerHTML = `<div class="screen-enter">${content}</div>`;
  app.querySelector('.actions').innerHTML = bottom;
  showError('');
}

function updateProgress() {
  const total = PROGRESS_STEPS.length;
  let step = PROGRESS_STEPS.indexOf(screen) + 1;
  let ratio = step / total;
  if (screen === 'generate') {
    step = total - 1;
    ratio = 0.94;
  } else if (screen === 'results') {
    step = total;
    ratio = 1;
  }
  if (step < 1) return;
  const progress = app.querySelector('.progress-track');
  if (!progress) return;
  progress.setAttribute('aria-valuenow', step);
  progress.firstElementChild.style.transform = `scaleX(${ratio})`;
  app.querySelector('.progress-label span').textContent = `Step ${step} of ${total}`;
  app.querySelector('.progress-label span:last-child').textContent = `${Math.round(ratio * 100)}% complete`;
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
      ${group === 'topics' ? icon(item.id) : ''}
      <span><span class="heading">${esc(item.label)}</span>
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
      return !!(profile.routine && profile.time);
    case 'frustrations':
      return !!profile.frustrations.length && profile.focusPrompt.trim().length >= PROMPT_MIN_LENGTH;
    case 'email':
      return isValidEmail(profile.email);
    default:
      return true;
  }
}

function nextButton(label = 'Continue') {
  return button(label, 'next', 'button full', !canContinue());
}

function inlineContinue(label = 'Continue →') {
  return `<div class="inline-continue">${button(label, 'next', 'button inline-pill', !canContinue())}</div>`;
}

function motivation() {
  return `<section id="motivation" aria-labelledby="motivation-heading">
    ${stepProgress()}
    <h2 id="motivation-heading" class="heading" tabindex="-1">What would you like to accomplish in 2027?</h2>
    <p class="body">Tap a goal to start building your daily show.</p>
    ${choices(GOALS, 'goal', 'goal-grid')}
    <div class="body live-error" role="alert"></div>
  </section>`;
}

const exampleShows = {
  ahead: ['The Daily Brief', (subject) => `What’s changing in ${subject} this week?`],
  career: ['The Next Move', (subject) => `What could ${subject} teach you about work?`],
  learn: ['Practice Notes', (subject) => `How to explain ${subject} to a beginner`],
  explore: ['A Closer Look', (subject) => `Where does ${subject} show up in everyday life?`],
  decide: ['The Timekeepers', (subject) => `How to weigh conflicting claims about ${subject}`],
  inspire: ['The Story Behind It', (subject) => `The discovery that changed how we think about ${subject}`],
};

function selectedTopics() {
  return profile.topics.map((id) => topicsCatalog.find((item) => item.id === id)).filter(Boolean);
}

function resolvedShowName() {
  if (state.preview?.content?.name) return state.preview.content.name;
  const custom = profile.listenerName?.trim();
  if (custom) {
    return custom.includes(' ') || /['’]s\b/i.test(custom) ? custom : `${custom}’s Daily Briefing`;
  }
  return exampleShows[profile.goal]?.[0] || 'The Timekeepers';
}

function syntheticShow() {
  const goal = GOALS.find((item) => item.id === profile.goal) || GOALS[4];
  const picks = selectedTopics();
  const first = picks[0] || topicsCatalog[0];
  const matrixSample = SAMPLE_MATRIX[goal.id]?.[profile.style] || SAMPLE_MATRIX.decide.clear;
  const [, question] = exampleShows[goal.id] || exampleShows.decide;
  const episodes = picks.slice(0, 3).map((topic, index) => ({
    title: topic.angle,
    topics: [topic.label],
    minutes: [4, 3, 3][index],
  }));
  if (episodes.length < 3) {
    episodes.push({ title: question(first.label.toLowerCase()), topics: [first.label], minutes: 3 });
  }
  if (episodes.length < 3) {
    episodes.push({ title: first.followUp, topics: [first.label], minutes: 3 });
  }
  return {
    name: resolvedShowName(),
    description: profile.focusPrompt
      ? `Built around: “${profile.focusPrompt}”`
      : `A daily ${profile.duration}-minute show tuned to help you ${goal.label.toLowerCase()}.`,
    cover: matrixSample.cover || first.category,
    duration: profile.duration || 10,
    episodes,
    audio: matrixSample.audio,
  };
}

function outcome() {
  const goal = GOALS.find((item) => item.id === profile.goal);
  const picks = selectedTopics();
  const [first] = picks;
  const show = syntheticShow();
  frame(
    `<h1 class="heading">Here’s what your show could sound like.</h1>
    <p class="body">Everything you want to know in one daily show—three episode ideas built to help you ${esc(goal.label.toLowerCase())}.</p>
    <div class="primary-card show-card">
      <div class="show-identity">
        ${artwork(first.category)}
        <div><h2 class="heading">${esc(show.name)}</h2>
          <p class="body">${esc(picks.map((item) => item.label).join(' · '))}</p>
          <p class="body meta">Daily · ${profile.duration} minutes · ${esc(goal.label)}</p>
        </div>
      </div>
      ${episodeList({ cover: first.category, episodes: show.episodes }, 'Your first 3 episodes')}
    </div>
    <p class="body follow-up">Next, choose how you want it delivered—pacing, depth, and voice style.</p>`,
    nextButton('Choose my show style'),
  );
}

const sampleCovers = [
  ['Technology', 'AI & technology', 'Technology changing what’s possible'],
  ['Business', 'Business & startups', 'Ideas, markets and what makes companies work'],
  ['Science', 'Science & discovery', 'The discoveries reshaping our understanding'],
  ['Culture', 'Culture & ideas', 'Art, design, books and perspectives'],
];

function topicPicker(showInlineCta = false) {
  const shortLabels = {
    'interactive-entertainment': 'Games and entertainment',
    relationships: 'Relationships',
  };
  const options = topicsCatalog.map((item) => ({
    ...item,
    label: shortLabels[item.id] || item.label,
    desc: item.description,
  }));
  return `<div class="topic-bar">
      <label class="search-field topic-tools">
        <span class="search-icon" aria-hidden="true"></span>
        <input class="body" type="search" id="topic-search" value="${esc(topicQuery)}" placeholder="Search 50+ topics" aria-label="Search 50+ topics">
      </label>
      ${showInlineCta ? inlineContinue('Preview my show →') : ''}
    </div>
    ${choices(options, 'topics', 'topic-grid')}
    <p class="body no-results" role="status" hidden>Try a different search or clear the search to see all topics.</p>`;
}

function topics() {
  const goal = GOALS.find((item) => item.id === profile.goal);
  frame(
    `
    <section class="sample-covers" aria-label="Sample covers">
      ${sampleCovers.map(([cover, title, description]) => `
        <div>
          <div class="sample-cover">${artwork(cover)}<h2 class="heading">${esc(title)}</h2></div>
          <p class="body">${esc(description)}</p>
        </div>`).join('')}
    </section>
    ${topicPicker()}`,
    `${nextButton('Preview my show')}`,
    `
      <h1 class="heading">${goal?.label || 'What gets you curious?'}</h1>
      <p class="body">Choose up to three topics you’d like to hear about.
        <span class="topic-count" role="status">${profile.topics.length} of ${limits.topics} selected</span>
      </p>
    `
  );
  if (profile.topics.length > INITIAL_TOPIC_LIMIT) showError('Keep up to three topics to continue.');
  filterTopics();
}

function filterTopics() {
  const query = topicQuery.trim().toLowerCase();
  const grid = app.querySelector('.topic-grid');
  if (!grid) return;
  grid.scrollTop = 0;
  const rows = grid.querySelectorAll('.choice');
  let matches = 0;
  topicsCatalog.forEach((item, index) => {
    const match = [item.label, item.description, item.category, item.id].some((text) =>
      text.toLowerCase().includes(query),
    );
    rows[index].hidden = !match;
    if (match) matches++;
  });
  app.querySelector('.no-results').hidden = matches > 0;
}

function taste() {
  tasteTouched = new Set();
  const groups = [
    ['Depth', DEPTHS, 'depth', ''],
    ['Presentation style', STYLES, 'style', stylePreFilled ? 'Pre-selected from your sample' : ''],
    ['Practical application', PRACTICALITY, 'practical', ''],
  ];
  frame(
    `<h1 class="heading">How should your show feel?</h1>
    <p class="body">Pick your depth, voice style, and takeaway focus. Completes automatically when you finish the third group.</p>
    ${groups
      .map(
        ([label, items, group, badge]) => `<section class="taste-section" data-taste-group="${group}">
      <div class="taste-head">
        <h2 class="heading">${label}</h2>
        ${badge ? `<span class="body prefill-pill">${esc(badge)}</span>` : ''}
      </div>
      ${choices(items, group)}
    </section>`,
      )
      .join('')}`,
    nextButton('Set my listening routine'),
  );
}

function schedule() {
  const lengths = DURATIONS.map((id) => ({ id, label: id + ' minutes' }));
  const routine = ROUTINES.find((item) => item.id === profile.routine);
  frame(
    `<h1 class="heading">When do you want to listen?</h1>
    <p class="body">Pick an episode length and daily moment that fits your schedule.</p>
    <section class="taste-section">
      <h2 class="heading">Episode length</h2>
      ${choices(lengths, 'duration', 'option-grid')}
    </section>
    <section class="taste-section">
      <h2 class="heading">Listening routine</h2>
      ${choices(ROUTINES, 'routine', 'option-grid')}
    </section>
    <div class="field"><label class="body" for="time">Preferred delivery time</label>
      <input class="body" id="time" type="time" required value="${esc(profile.time)}">
      <span class="body meta" id="routine-description">${esc(routine?.desc || 'We’ll have your episode waiting before this time.')}</span>
    </div>`,
    nextButton('Add my focus prompt'),
  );
}

function frustrations() {
  const count = profile.focusPrompt.trim().length;
  const remaining = Math.max(0, PROMPT_MIN_LENGTH - count);
  frame(
    `<h1 class="heading">What makes learning harder right now?</h1>
    <p class="body">Choose up to four friction points, then tell us one real question on your mind this month.</p>
    ${choices(FRUSTRATIONS, 'frustrations', 'stack-options frustration-grid')}
    <section class="prompt-card primary-card">
      <div class="field">
        <label class="body" for="listener-name">Your first name or show title <span class="meta">(optional)</span></label>
        <input class="body" id="listener-name" type="text" maxlength="60" value="${esc(profile.listenerName)}" placeholder="e.g., Sarah or Bryant’s Briefing" autocomplete="given-name">
      </div>
      <div class="field">
        <label class="body" for="focus-prompt">What’s one decision, skill, or problem on your mind this month? <span class="meta">(required)</span></label>
        <textarea class="body" id="focus-prompt" rows="3" maxlength="${PROMPT_MAX_LENGTH}" placeholder="e.g., Deciding whether to hire our first sales lead or keep doing founder-led sales through Q2...">${esc(profile.focusPrompt)}</textarea>
        <div class="prompt-meta body meta">
          <span id="prompt-counter" class="${remaining === 0 ? 'counter-ready' : ''}">${
            remaining === 0 ? `${count} characters · Ready ✓` : `${count} / ${PROMPT_MIN_LENGTH} min characters (${remaining} more)`
          }</span>
          <span>Echoed directly into Episode 1</span>
        </div>
      </div>
      ${inlineContinue('Continue to delivery →')}
    </section>`,
    nextButton('Continue to delivery'),
  );
}

function emailStep() {
  const showName = resolvedShowName();
  const hasEmail = isValidEmail(profile.email);
  frame(
    `<h1 class="heading">Where should we send ${esc(showName)}?</h1>
    <p class="body">Enter your email so we can build Episode 1 around your prompt and send your private listening link.</p>
    <div class="primary-card echo-card">
      <p class="body meta">Building Episode 1 for <strong>${esc(showName)}</strong></p>
      <p class="body echo-quote">“${esc(profile.focusPrompt)}”</p>
    </div>
    <section class="primary-card email-card">
      <div class="field">
        <label class="body" for="lead-email">Email address</label>
        <input class="body" id="lead-email" type="email" autocomplete="email" maxlength="254" required value="${esc(profile.email)}" placeholder="you@email.com">
        <p class="body meta email-reassurance" id="email-reassurance">${
          hasEmail
            ? `Episode 1 will be sent to <strong>${esc(profile.email.trim())}</strong>`
            : 'Episode 1 will be sent to your inbox as soon as your show is ready.'
        }</p>
      </div>
      <details class="delivery-accordion" ${profile.alertPhone ? 'open' : ''}>
        <summary class="body">Text or WhatsApp alert (Optional) — Get your daily link faster</summary>
        <div class="accordion-body">
          <div class="channel-row" role="group" aria-label="Alert channel">
            <button type="button" class="body style-pill" data-act="alert-channel" data-value="sms" aria-pressed="${profile.alertChannel !== 'whatsapp'}">Text (SMS)</button>
            <button type="button" class="body style-pill" data-act="alert-channel" data-value="whatsapp" aria-pressed="${profile.alertChannel === 'whatsapp'}">WhatsApp</button>
          </div>
          <div class="field">
            <label class="body" for="alert-phone">Mobile number</label>
            <input class="body" id="alert-phone" type="tel" autocomplete="tel" maxlength="25" value="${esc(profile.alertPhone)}" placeholder="+1 (555) 234-5678">
          </div>
        </div>
      </details>
      ${inlineContinue('Build my daily show →')}
    </section>`,
    nextButton('Build my daily show'),
  );
}

function generationStages() {
  const picks = selectedTopics();
  const topicSummary = picks.map((t) => t.label).join(', ');
  const styleLabel = STYLES.find((s) => s.id === profile.style)?.label.toLowerCase() || 'clear and concise';
  return [
    `Mapping your ${picks.length} ${picks.length === 1 ? 'topic' : 'topics'} (${topicSummary})`,
    'Drafting Episode 1 outline around your focus prompt',
    `Calibrating ${styleLabel} voice & ${profile.duration}-minute pacing`,
  ];
}

function generate() {
  if (!demoGeneration && state.preview?.status === 'failed') {
    frame(
      `<h1 class="heading">We couldn’t finish your show.</h1>
      <p class="body">${esc(state.preview.error)}</p>`,
      button('Try again', 'retry', 'button full'),
    );
    return;
  }
  generationStart = performance.now();
  generationStep = 0;
  const showName = resolvedShowName();
  const stages = generationStages();
  frame(`<div class="generation-stage">
    <h1 class="heading">Generating ${esc(showName)}…</h1>
    <p class="body">Tailoring Episode 1 to your topics, routine, and focus prompt.</p>
    ${profile.focusPrompt ? `<p class="body meta generation-echo">“${esc(profile.focusPrompt)}”</p>` : ''}
    <div class="primary-card generation-list body" role="status">
      ${stages.map((label) => `<div><span class="marker" aria-hidden="true"></span><span>${esc(label)}</span></div>`).join('')}
    </div>
  </div>`);
  updateGeneration();
}

function updateGeneration() {
  const elapsed = performance.now() - generationStart;
  const stageMs = demoGeneration ? 2100 : 1800;
  const actual = demoGeneration
    ? Math.min(3, generationStep + (elapsed >= stageMs ? 1 : 0))
    : state.preview?.status === 'ready'
      ? 3
      : state.preview?.stage ?? 0;

  if (actual > generationStep && elapsed >= stageMs) {
    generationStep++;
    generationStart = performance.now();
  }
  if (generationStep >= 3) {
    demoGeneration = false;
    return navigate('checkout', true);
  }
  app.querySelectorAll('.generation-list > div').forEach((row, index) => {
    const status = index < generationStep ? 'done' : index === generationStep ? 'working' : 'waiting';
    if (row.dataset.status !== status) row.dataset.status = status;
  });
  if (demoGeneration || actual > generationStep) {
    pollTimer = setTimeout(updateGeneration, Math.max(120, stageMs - (performance.now() - generationStart)));
  } else {
    pollTimer = setTimeout(refreshPreview, 1000);
  }
}

function previewEpisode() {
  if (state.preview?.content?.episodes?.[0]) {
    return {
      ...state.preview.content.episodes[0],
      id: 'personal-preview',
      preview: true,
      audio: state.preview.audio,
    };
  }
  const fallback = syntheticShow();
  return {
    ...fallback.episodes[0],
    id: 'personal-preview-sample',
    preview: true,
    audio: fallback.audio,
  };
}

function pricingBreakdown() {
  const annualBase = state.offer?.annual_cents ?? 12000;
  const annualCompare = state.offer?.annual_compare_cents ?? 18000;
  const monthlyBase = state.offer?.monthly_cents ?? 1500;
  const addonsConfig = state.offer?.addons ?? {
    transcripts: { annual_cents: 3600, annual_compare_cents: 4800, monthly_cents: 400 },
    weekend: { annual_cents: 4800, annual_compare_cents: 6000, monthly_cents: 500 },
  };
  const isAnnual = billingCycle === 'annual';
  const baseCents = isAnnual ? annualBase : monthlyBase;
  const transcriptsCents = selectedAddons.transcripts
    ? isAnnual
      ? addonsConfig.transcripts.annual_cents
      : addonsConfig.transcripts.monthly_cents
    : 0;
  const weekendCents = selectedAddons.weekend
    ? isAnnual
      ? addonsConfig.weekend.annual_cents
      : addonsConfig.weekend.monthly_cents
    : 0;
  const totalCents = baseCents + transcriptsCents + weekendCents;
  const suffix = isAnnual ? '/yr' : '/mo';
  return {
    isAnnual,
    annualBase,
    annualCompare,
    annualSavings: annualCompare - annualBase,
    annualMonthlyEquiv: Math.round(annualBase / 12),
    monthlyBase,
    addonsConfig,
    baseCents,
    transcriptsCents,
    weekendCents,
    totalCents,
    suffix,
  };
}

function checkout() {
  const show = state.preview?.content || syntheticShow();
  const goal = GOALS.find((item) => item.id === profile.goal) || GOALS[4];
  const routine = ROUTINES.find((item) => item.id === profile.routine) || ROUTINES[0];
  const depthLabel = DEPTHS.find((item) => item.id === profile.depth)?.label || 'Balanced explanation';
  const styleLabel = STYLES.find((item) => item.id === profile.style)?.label || 'Clear and concise';
  const practicalLabel = PRACTICALITY.find((item) => item.id === profile.practical)?.label || 'Practical application';
  const picks = selectedTopics();
  const topicText = picks.map((item) => item.label).join(', ') || 'Decision-making, History, Productivity';
  const deliveryTime = formatClock(profile.time);
  const deliveryEmail = profile.email || state.paymentEmail || 'you@email.com';
  const review = GOAL_REVIEWS[goal.id] || GOAL_REVIEWS.decide;
  const p = pricingBreakdown();
  const ep1 = previewEpisode();

  frame(
    `<div class="activation-cart">
      <header class="cart-header">
        <h1 class="heading">Your daily show is built.</h1>
        <p class="body">One step left to unlock <strong>${esc(show.name)}</strong>—tuned for ${esc(goal.label.toLowerCase())}, ${profile.duration} minutes each ${esc(routine.label.toLowerCase())} at ${esc(deliveryTime)}.</p>
      </header>

      <section class="primary-card cart-preview-card" aria-label="Episode 1 preview">
        <div class="cart-preview-head">
          <p class="body meta">Your Daily Show: <strong>${esc(show.name)}</strong> — Ep 1 ready</p>
          ${profile.focusPrompt ? `<p class="body echo-quote">“${esc(profile.focusPrompt)}”</p>` : ''}
        </div>
        ${offerPreview(show.cover, ep1)}
      </section>

      <details class="primary-card summary-accordion">
        <summary class="summary-row">
          <span class="heading">${esc(show.name)} · Daily ${profile.duration}-min show</span>
          <span class="body summary-price">${p.isAnnual ? `${formatMoney(p.annualMonthlyEquiv)}/mo (billed annually)` : `${formatMoney(p.monthlyBase)}/mo (billed monthly)`}</span>
        </summary>
        <dl class="summary-details body">
          <div><dt>Goal</dt><dd>${esc(goal.label)}</dd></div>
          <div><dt>Topics</dt><dd>${esc(topicText)}</dd></div>
          ${profile.focusPrompt ? `<div><dt>Your focus</dt><dd>“${esc(profile.focusPrompt)}”</dd></div>` : ''}
          <div><dt>Style</dt><dd>${esc(depthLabel)} · ${esc(styleLabel)} · ${esc(practicalLabel)}</dd></div>
          <div><dt>Schedule</dt><dd>${profile.duration} minutes · ${esc(routine.label)} · ${esc(deliveryTime)}</dd></div>
          <div><dt>Base plan (${p.isAnnual ? 'Annual' : 'Monthly'})</dt><dd>${
            p.isAnnual
              ? `<s>${formatMoney(p.annualCompare)}/yr</s> ${formatMoney(p.annualBase)}/yr (Save ${formatMoney(p.annualSavings)})`
              : `${formatMoney(p.monthlyBase)}/mo`
          }</dd></div>
          <div><dt>Topic &amp; tone recalibrations</dt><dd class="free-label">FREE</dd></div>
          ${selectedAddons.transcripts ? `<div><dt>Action Notes &amp; Transcripts</dt><dd>+${formatMoney(p.transcriptsCents)}${p.suffix}</dd></div>` : ''}
          ${selectedAddons.weekend ? `<div><dt>Weekend Deep-Dive Edition</dt><dd>+${formatMoney(p.weekendCents)}${p.suffix}</dd></div>` : ''}
          <div class="summary-total"><dt>Due today</dt><dd>${formatMoney(p.totalCents)}</dd></div>
        </dl>
      </details>

      <section class="risk-banner" aria-label="Refund guarantee">
        <span class="shield-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" class="icon"><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z"/><path d="M9.5 12.2l1.8 1.8 3.7-4"/></svg>
        </span>
        <div>
          <h2 class="heading">14-day full refund. Cancel in one click.</h2>
          <p class="body">Listen for two weeks. If your daily show doesn’t earn a spot in your morning, email us or click cancel in settings for a full refund—no calls, no hoops.</p>
        </div>
      </section>

      <section class="cart-section" aria-labelledby="billing-heading">
        <p class="body section-label" id="billing-heading">CHOOSE YOUR BILLING</p>
        <p class="body meta">Flat pricing for every listener. Your price never increases based on your topics, goals, or prompt length.</p>
        <div class="plan-grid">
          <button type="button" class="plan-card" data-act="select-plan" data-value="annual" aria-pressed="${p.isAnnual}">
            <div class="pill-row">
              <span class="body pill pill-accent">BEST VALUE</span>
              <span class="body pill pill-green">Save ${formatMoney(p.annualSavings)}/yr</span>
            </div>
            <div class="plan-price heading">${formatMoney(p.annualMonthlyEquiv)} <span class="body">/ month</span></div>
            <p class="body meta">Billed ${formatMoney(p.annualBase)} once per year (<s>${formatMoney(p.annualCompare)}</s>)</p>
            <p class="body plan-desc">Full access to your daily show + private RSS feed for Apple Podcasts &amp; Spotify.</p>
          </button>
          <button type="button" class="plan-card" data-act="select-plan" data-value="monthly" aria-pressed="${!p.isAnnual}">
            <div class="pill-row">
              <span class="body pill pill-muted">FLEXIBLE</span>
            </div>
            <div class="plan-price heading">${formatMoney(p.monthlyBase)} <span class="body">/ month</span></div>
            <p class="body meta">Billed monthly · Switch or cancel anytime</p>
            <p class="body plan-desc">Same show, same personalization. Pay month by month while you test the habit.</p>
          </button>
        </div>
      </section>

      <section class="cart-section" aria-labelledby="addons-heading">
        <p class="body section-label" id="addons-heading">OPTIONAL ADD-ONS</p>
        <p class="body meta">Everything you need is included above. Add only what fits how you learn.</p>
        <div class="addon-stack">
          <button type="button" class="addon-card" data-act="toggle-addon" data-value="transcripts" aria-pressed="${selectedAddons.transcripts}">
            <span class="addon-check" aria-hidden="true">${selectedAddons.transcripts ? '✓' : ''}</span>
            <div class="addon-copy">
              <div class="addon-top">
                <div class="pill-row">
                  <span class="body pill pill-accent">MOST POPULAR</span>
                  ${p.isAnnual ? `<span class="body pill pill-green">Save ${formatMoney(p.addonsConfig.transcripts.annual_compare_cents - p.addonsConfig.transcripts.annual_cents)}/yr</span>` : ''}
                </div>
                <span class="body addon-price">${
                  p.isAnnual
                    ? `<s>${formatMoney(p.addonsConfig.transcripts.annual_compare_cents)}/yr</s> +${formatMoney(p.addonsConfig.transcripts.annual_cents)}/yr`
                    : `+${formatMoney(p.addonsConfig.transcripts.monthly_cents)}/mo`
                }</span>
              </div>
              <h3 class="heading">Written Briefs &amp; Key Takeaways</h3>
              <ul class="body addon-bullets">
                <li>Full searchable transcript synced to every episode</li>
                <li>3-bullet daily summary card sent with your morning link</li>
                <li>One-tap export of quotes and mental models to your notes</li>
              </ul>
            </div>
          </button>

          <button type="button" class="addon-card" data-act="toggle-addon" data-value="weekend" aria-pressed="${selectedAddons.weekend}">
            <span class="addon-check" aria-hidden="true">${selectedAddons.weekend ? '✓' : ''}</span>
            <div class="addon-copy">
              <div class="addon-top">
                <div class="pill-row">
                  <span class="body pill pill-muted">EXTENDED LISTENING</span>
                </div>
                <span class="body addon-price">${
                  p.isAnnual
                    ? `<s>${formatMoney(p.addonsConfig.weekend.annual_compare_cents)}/yr</s> +${formatMoney(p.addonsConfig.weekend.annual_cents)}/yr`
                    : `+${formatMoney(p.addonsConfig.weekend.monthly_cents)}/mo`
                }</span>
              </div>
              <h3 class="heading">One 25-Minute Saturday Deep Dive</h3>
              <p class="body meta">Go past the daily ${profile.duration}-minute format with a long-form synthesis connecting your week’s topics.</p>
            </div>
          </button>

          <div class="addon-card addon-included" role="status">
            <span class="addon-check included-check" aria-hidden="true">✓</span>
            <div class="addon-copy">
              <div class="addon-top">
                <div class="pill-row">
                  <span class="body pill pill-green">∞ INCLUDED</span>
                  <span class="body pill pill-green">FREE</span>
                </div>
                <span class="body addon-price free-label">FREE</span>
              </div>
              <h3 class="heading">Unlimited Show Recalibrations</h3>
              <p class="body meta">Swap goals, adjust pacing, or shift depth anytime as your priorities change.</p>
              <p class="body free-microcopy">Included free on every plan</p>
            </div>
          </div>
        </div>
      </section>

      <figure class="primary-card proof-quote" aria-label="Listener review">
        <figcaption class="body meta"><strong>${esc(review.author)}</strong> · ${esc(review.context)}</figcaption>
        <blockquote class="body">“${esc(review.quote)}”</blockquote>
        <p class="body meta proof-badge">${esc(review.badge)}</p>
      </figure>

      <section class="primary-card final-summary" aria-label="Order summary">
        <dl class="summary-details body">
          <div>
            <dt>Show plan (${p.isAnnual ? 'Annual' : 'Monthly'})</dt>
            <dd>${
              p.isAnnual
                ? `<s>${formatMoney(p.annualCompare)}/yr</s> ${formatMoney(p.annualBase)}/yr (Save ${formatMoney(p.annualSavings)})`
                : `${formatMoney(p.monthlyBase)}/mo`
            }</dd>
          </div>
          <div><dt>+ Unlimited recalibrations</dt><dd class="free-label">FREE</dd></div>
          ${selectedAddons.transcripts ? `<div><dt>+ Written Briefs &amp; Key Takeaways</dt><dd>+${formatMoney(p.transcriptsCents)}${p.suffix}</dd></div>` : ''}
          ${selectedAddons.weekend ? `<div><dt>+ Saturday 25-Min Deep Dive</dt><dd>+${formatMoney(p.weekendCents)}${p.suffix}</dd></div>` : ''}
          <div class="summary-total">
            <dt>Total due today</dt>
            <dd>${formatMoney(p.totalCents)} <span class="meta">(${p.isAnnual ? 'renews in 12 months' : 'renews monthly'} · cancel anytime)</span></dd>
          </div>
        </dl>
        <p class="body delivery-row">
          <svg viewBox="0 0 24 24" class="icon" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>
          <span>Episode 1 link and private RSS arrive at <strong>${esc(deliveryEmail)}</strong> right after checkout.</span>
        </p>
      </section>
    </div>`,
    `${button(`Start My Daily Show — ${formatMoney(p.totalCents)}${p.suffix}`, 'pay', 'button full')}
     <p class="body meta action-note">Encrypted checkout · Same flat rate for everyone · 14-day refund guarantee</p>`,
  );
}

function testCheckout() {
  const p = pricingBreakdown();
  frame(`<h1 class="heading">Test checkout</h1>
    <section class="primary-card checkout-card">
      <h2 class="heading">${esc(resolvedShowName())}</h2>
      <p class="body">${formatMoney(p.totalCents)}${p.suffix} (${p.isAnnual ? 'Annual' : 'Monthly'})</p>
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
    <h1 class="heading">${paid ? 'Open your show' : 'Sign in to PodForMe'}</h1>
    <p class="body">${
      testCode && code
        ? 'Your test code is <strong>' + esc(testCode) + '</strong>. Enter it below to open your show.'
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
      <button class="body button full" type="submit">${code ? 'Open my show' : state.offer.mobileTest ? 'Show my test code' : 'Send my code'}</button>
    </form>
    ${code ? button('Send a new code', 'resend', 'link-button') : ''}
    <div class="body live-error" role="alert"></div>
  </main>${footer()}`;
}

function activation() {
  app.innerHTML = listener(state.library, selectedEpisode);
  if (state.offer.mobileTest) {
    app.querySelector('[data-act="billing"]').textContent = 'Test subscription';
  }
  pollTimer = setTimeout(refreshLibrary, state.library.episodes[0]?.status === 'generating' ? 3000 : 60000);
}

function editTopics() {
  const { ids, version } = state.library.topics;
  const draft = [...ids];
  topicDraft = draft;
  topicQuery = '';
  const dialog = document.createElement('dialog');
  dialog.className = 'topic-editor';
  dialog.setAttribute('aria-labelledby', 'edit-heading');
  dialog.innerHTML = `<h2 class="heading" id="edit-heading">Your topics</h2>
    <p class="body">Choose up to ${LIBRARY_TOPIC_LIMIT} topics for future episodes.
      <span class="topic-count" role="status">${ids.length} of ${LIBRARY_TOPIC_LIMIT} selected</span>
    </p>
    ${topicPicker(false)}
    <div class="body live-error" role="alert"></div>
    <div class="actions">
      ${button('Cancel', 'cancel-topics', 'button secondary')}
      ${button('Save topics', 'save-topics')}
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
    if (next.library.topics.version) app.querySelector('[aria-label="Coming up"]')?.remove();
    app.querySelector('.library-topics').textContent = topicLabels(next.library.topics.ids);
    app.querySelector('.topic-status').textContent = 'Topics saved for future episodes.';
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
    const edit = app.querySelector('[data-act="edit-topics"]');
    if (edit) edit.hidden = !next.library.topics?.canEdit;
    if (current?.status !== previous?.status || current?.id !== previous?.id) {
      const audio = app.querySelector('audio');
      if (audio && !audio.paused) {
        app.querySelector('.episode-update').textContent = 'Your new episode is ready.';
        audio.addEventListener('ended', () => navigate('activation', true), { once: true });
        return;
      }
      navigate('activation', true);
    } else pollTimer = setTimeout(refreshLibrary, current?.status === 'generating' ? 3000 : 60000);
  } catch {
    if (screen === 'activation') pollTimer = setTimeout(refreshLibrary, 5000);
  }
}

function privacy() {
  app.innerHTML = `${header()}<main class="privacy-panel">
    <h1 class="heading">Privacy and data</h1>
    <p class="body">Your choices and preview are saved in a private session on this browser. After checkout, we use your email for delivery, sign-in, and account access.</p>
    <p class="body">Optional analytics are off by default. We keep operational records for preview generation and recovery. Optional analytics exclude your email, transcripts and source content.</p>
    <label class="body consent"><input id="analytics-consent" type="checkbox" ${state.consent ? 'checked' : ''}><span>Allow optional product analytics for funnel and listening measurement.</span></label>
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
  frustrations,
  email: emailStep,
  generate,
  results: checkout,
  checkout,
  activation,
  privacy,
};

function showGoals() {
  const section = app.querySelector('#motivation');
  section?.scrollIntoView({ block: 'start' });
  section?.querySelector('h2')?.focus({ preventScroll: true });
}

function navigate(next, replace = false) {
  clearTimeout(pollTimer);
  clearTimeout(autoAdvanceTimer);
  topicDraft = undefined;
  if (next === 'landing') next = firstStep;
  if (next === 'results') next = 'checkout';
  if (!state.locked && funnel.includes(next)) {
    if (!profile.goal) next = firstStep;
    else if (next !== firstStep && (!profile.topics.length || profile.topics.length > INITIAL_TOPIC_LIMIT)) next = 'topics';
  }
  const showSample =
    next === firstStep && replace && (location.hash === '#sample' || location.pathname === '/sample');
  const focusGoals =
    next === firstStep && (screen === 'topics' || (replace && location.hash === '#motivation'));
  const route = showSample ? '/#sample' : focusGoals ? '/#motivation' : routes[next] || '/start';
  history[replace ? 'replaceState' : 'pushState']({ screen: next }, '', route);
  screen = next;
  opened = Date.now();
  pages[next]();
  wireMedia();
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
  if (funnel.includes(screen)) eventStep('funnel_step_viewed');
  if (next === 'checkout') track('offer_viewed');
}

function resume() {
  if (location.pathname === '/privacy') return 'privacy';
  if (state.library) return 'activation';
  if (location.pathname === '/login') return 'login';
  if (state.locked) return state.step === 'results' ? 'checkout' : state.step;
  if (state.legacy || ['/', '/sample'].includes(location.pathname)) return firstStep;
  if (location.pathname === '/today') return 'login';
  return state.step === 'results' ? 'checkout' : state.step;
}

async function refreshPreview() {
  try {
    const next = await api('/api/session');
    if (screen !== 'generate') return;
    apply(next);
    if (next.preview?.status === 'failed' || !next.preview) return navigate(state.step, true);
    showError('');
    updateGeneration();
  } catch {
    if (screen !== 'generate') return;
    showError('Connection interrupted. Checking again shortly…');
    pollTimer = setTimeout(refreshPreview, 3000);
  }
}

function wireMedia() {
  app.querySelectorAll('.tracked-audio').forEach((audio) => {
    if (audio.closest('.offer-preview')) bindOfferPreview(audio);
    const mediaId = audio.dataset.mediaId;
    const media = { media_id: mediaId };
    const episode = state.library?.episodes.find((item) => item.id === mediaId);
    if (episode) {
      const progress = () => {
        if (audio.currentTime > 0)
          void api('/api/progress', { id: mediaId, seconds: audio.currentTime }).then(({ finished }) => {
            if (finished && screen === 'activation' && !state.library.topics?.canEdit) {
              clearTimeout(pollTimer);
              void refreshLibrary();
            }
          }).catch(() => {});
      };
      audio.addEventListener('loadedmetadata', () => {
        if (episode.position > 0 && episode.position < audio.duration - 2)
          audio.currentTime = episode.position;
      });
      audio.addEventListener('pause', progress);
      audio.addEventListener('ended', progress);
      let checkpoint = 0;
      audio.addEventListener('timeupdate', () => {
        if (!audio.paused && Math.abs(audio.currentTime - checkpoint) > 15) {
          checkpoint = audio.currentTime;
          progress();
        }
      });
    }
    if (mediaId === 'personal-preview' && state.preview?.id) media.preview_id = state.preview.id;
    let last = 0;
    let listened = 0;
    audio.addEventListener('play', () => {
      last = audio.currentTime;
      track('media_started', media);
    });
    audio.addEventListener('seeking', () => {
      last = audio.currentTime;
    });
    audio.addEventListener('timeupdate', () => {
      const delta = audio.currentTime - last;
      last = audio.currentTime;
      if (audio.seeking || delta <= 0 || delta >= 2) return;
      listened += delta;
      const thresholds = [
        [10, 'p10'],
        [30, 'p30'],
        [audio.duration * 0.5, 'p50'],
        [audio.duration * 0.9, 'p90'],
      ];
      for (const [seconds, milestone] of thresholds) {
        const token = mediaId + milestone;
        if (!(listened >= seconds) || mediaMilestones.has(token)) continue;
        mediaMilestones.add(token);
        const details = { ...media, milestone, listened_ms: Math.round(listened * 1000) };
        track('media_engaged', details);
        track('media_progress', details);
      }
    });
    audio.addEventListener('ended', () => {
      const details = { ...media, listened_ms: Math.round(listened * 1000) };
      track('media_ended', details);
      if (listened >= audio.duration * 0.9) track('episode_completed', details);
    });
  });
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
  if (saving || state.locked || state.legacy || !profile.time) return;
  saveTimer = setTimeout(() => {
    const step = screen;
    const draft = structuredClone(profile);
    pendingSave = pendingSave
      .then(async () => {
        if (state.locked || screen !== step) return;
        state = await saveProfile(draft, step === firstStep ? state.step : step);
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
    wireMedia();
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
  preview.outerHTML = `<div class="switcher-preview switcher-enter" data-switcher-preview>${switcherPreview(goal, style)}</div>`;
  showError('', existing);
  wireMedia();
}

function choose(element) {
  const { group, value } = element.dataset;
  const selected = group === 'topics' && topicDraft ? topicDraft : profile[group];
  const limit = topicDraft ? LIBRARY_TOPIC_LIMIT : limits[group];
  const scope = element.closest('dialog') || app;
  if (Array.isArray(selected)) {
    const index = selected.indexOf(value);
    if (index !== -1) selected.splice(index, 1);
    else if (selected.length < limit) selected.push(value);
    else {
      showError(`Choose up to ${limit} ${group}.`, scope);
      return;
    }
    element.setAttribute('aria-pressed', String(index === -1));
    if (group === 'topics')
      scope.querySelector('.topic-count').textContent = `${selected.length} of ${limit} selected`;
  } else {
    app.querySelector(`[data-group="${group}"][aria-pressed="true"]`)?.setAttribute('aria-pressed', 'false');
    element.setAttribute('aria-pressed', 'true');
    profile[group] = group === 'duration' ? Number(value) : value;
    if (group === 'routine') {
      const routine = ROUTINES.find((item) => item.id === value);
      const desc = app.querySelector('#routine-description');
      const timeInput = app.querySelector('#time');
      if (desc && routine) desc.textContent = routine.desc;
      if (routine && timeInput) {
        profile.time = routine.time;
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
  updateContinue();
  saveDraft();

  // Auto-advance single-select steps
  if (screen === 'motivation' && group === 'goal') {
    switcherGoal = value;
    clearTimeout(autoAdvanceTimer);
    autoAdvanceTimer = setTimeout(() => void transition('next'), 180);
  } else if (screen === 'taste' && ['depth', 'style', 'practical'].includes(group)) {
    tasteTouched.add(group);
    if (group === 'style') stylePreFilled = false;
    if (canContinue() && (tasteTouched.size >= 3 || group === 'practical')) {
      clearTimeout(autoAdvanceTimer);
      autoAdvanceTimer = setTimeout(() => void transition('next'), 220);
    }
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
    stylePreFilled = true;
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
  saving = true;
  clearTimeout(saveTimer);
  clearTimeout(autoAdvanceTimer);
  const form = app.querySelector('#login-form');
  const submit = form?.querySelector('button');
  if (submit) submit.disabled = true;
  try {
    await pendingSave;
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
      if (screen === firstStep && !state.started) {
        state = await api('/api/start', {});
        track('funnel_started');
      }
      if (next === 'generate') {
        eventStep('funnel_step_completed');
        eventStep('funnel_completed');
        try {
          const result = await api('/api/preview', { profile, revision: state.revision });
          demoGeneration = false;
          apply(result);
          navigate('generate');
        } catch (problem) {
          if (problem.status === 503) {
            if (problem.state) apply(problem.state);
            demoGeneration = true;
            navigate('generate');
          } else {
            throw problem;
          }
        }
      } else {
        const result = await saveProfile(profile, next);
        eventStep(action === 'back' ? 'funnel_step_back' : 'funnel_step_completed');
        apply(result);
        navigate(state.step);
      }
    } else if (action === 'retry') {
      apply(await api('/api/preview', {}));
      navigate(state.step, true);
    } else if (action === 'checkout') {
      apply(await api('/api/offer', {}));
      navigate(state.step);
    } else if (action === 'pay') {
      if (state.offer.mobileTest) return testCheckout();
      track('checkout_started');
      const { url } = await api('/api/checkout', { billing: billingCycle, addons: selectedAddons });
      location.assign(url);
    } else if (action === 'cancel-test') {
      app.querySelector('.back').dataset.act = 'back';
      navigate('checkout', true);
    } else if (action === 'confirm-test' && state.offer.mobileTest) {
      track('checkout_started');
      const { url } = await api('/api/checkout', { billing: billingCycle, addons: selectedAddons });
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
    } else if (action === 'retry-episode') {
      apply(await api('/api/episodes/retry', {}));
      navigate('activation', true);
    }
  } catch (problem) {
    handleError(problem);
  } finally {
    saving = false;
    if (submit) submit.disabled = false;
  }
}

app.addEventListener('click', async (event) => {
  const element = event.target.closest('[data-act]');
  if (!element) return;
  event.preventDefault();
  if (saving) return;
  const { act, value } = element.dataset;
  if (['start', 'next', 'checkout', 'sample', 'retry', 'build-like-this'].includes(act)) {
    track('cta_activated', { cta_id: act, step_id: screen });
  }
  if (act === 'choose') return choose(element);
  if (act === 'switch-goal') {
    switcherGoal = value;
    rerenderSwitcher();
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
  if (act === 'alert-channel') {
    profile.alertChannel = value === 'whatsapp' ? 'whatsapp' : 'sms';
    app.querySelectorAll('[data-act="alert-channel"]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.value === profile.alertChannel));
    });
    saveDraft();
    return;
  }
  if (act === 'select-plan') {
    billingCycle = value === 'monthly' ? 'monthly' : 'annual';
    checkout();
    wireMedia();
    return;
  }
  if (act === 'toggle-addon') {
    if (value === 'transcripts' || value === 'weekend') {
      selectedAddons[value] = !selectedAddons[value];
      checkout();
      wireMedia();
    }
    return;
  }
  if (act === 'edit-topics') return editTopics();
  if (act === 'cancel-topics') return element.closest('dialog').close();
  if (act === 'save-topics') return saveTopics();
  if (act === 'sample') {
    track('proof_viewed', { proof_id: 'landing-sample' });
    const sample = app.querySelector('#sample');
    const audio = sample?.querySelector('audio');
    sample?.scrollIntoView({ block: 'start' });
    showError('', sample || app);
    if (audio) {
      await audio.play().catch(() => showError('Unable to play this episode. Please try again.', sample));
    }
    return;
  }
  if (act === 'login') return navigate('login');
  if (act === 'play') {
    if (state.library && value !== app.querySelector('audio')?.dataset.mediaId) {
      selectedEpisode = value;
      navigate('activation', true);
    }
    const audio = element.closest('.offer-preview')?.querySelector('audio') || app.querySelector('audio');
    if (!audio) return;
    if (audio.paused)
      await audio.play().catch(() => showError('Unable to play this episode. Please try again.'));
    else audio.pause();
    return;
  }
  if (act === 'feedback') {
    const id = app.querySelector('audio').dataset.mediaId;
    try {
      const updated = await api('/api/feedback', { id, value });
      const current = state.library.episodes.find((ep) => ep.id === id);
      Object.assign(current, updated);
      app.querySelectorAll('[data-act=feedback]').forEach((btn) => {
        const active = btn.dataset.value === 'save' ? updated.saved : updated.feedback === btn.dataset.value;
        btn.setAttribute('aria-pressed', String(active));
      });
      if (value === 'save') {
        element.textContent = updated.saved ? 'Saved' : 'Save';
        const saved = state.library.episodes.filter((ep) => ep.saved);
        const section = app.querySelector('[aria-label="Saved episodes"]');
        section?.remove();
        if (saved.length) {
          const list = episodeList(
            { cover: state.library.show.cover, episodes: saved },
            'Saved episodes',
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

app.addEventListener('input', (event) => {
  const { id, value } = event.target;
  if (id === 'topic-search') {
    topicQuery = value;
    filterTopics();
  } else if (id === 'time') {
    profile.time = value;
    updateContinue();
    saveDraft();
  } else if (id === 'listener-name') {
    profile.listenerName = value;
    saveDraft();
  } else if (id === 'focus-prompt') {
    profile.focusPrompt = value;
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
    const reassurance = app.querySelector('#email-reassurance');
    if (reassurance) {
      reassurance.innerHTML = isValidEmail(profile.email)
        ? `Episode 1 will be sent to <strong>${esc(profile.email)}</strong>`
        : 'Episode 1 will be sent to your inbox as soon as your show is ready.';
    }
    updateContinue();
    saveDraft();
  } else if (id === 'alert-phone') {
    profile.alertPhone = value;
    saveDraft();
  }
});

app.addEventListener('change', async (event) => {
  const field = event.target;
  if (field.id === 'analytics-consent') {
    try {
      state.consent = (await api('/api/consent', { enabled: field.checked })).consent;
    } catch (problem) {
      field.checked = state.consent;
      handleError(problem);
    }
  }
});

app.addEventListener('submit', (event) => {
  if (event.target.id !== 'login-form') return;
  event.preventDefault();
  void transition(loginEmail ? 'verify' : 'send-code');
});

window.addEventListener('popstate', async () => {
  if (state.locked) {
    const next = location.pathname === '/privacy' ? 'privacy' : state.step;
    if (screen !== next) navigate(next, true);
    else history.replaceState({ screen }, '', routes[screen]);
    return;
  }
  clearTimeout(saveTimer);
  await pendingSave;
  const target = history.state?.screen || firstStep;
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
    const params = new URLSearchParams(location.search);
    const goalParam = resolveGoalParam(params.get('goal'));
    const styleParam = STYLES.some((s) => s.id === params.get('style')) ? params.get('style') : '';

    apply(await api('/api/session' + location.search));

    // Paid-ad stripped entry: /start?goal=skill pre-selects goal and auto-skips to Topics
    if (location.pathname === '/start' && goalParam && !state.locked && !state.library) {
      adMode = true;
      if (!state.started) {
        state = await api('/api/start', {});
        track('funnel_started');
      }
      profile.goal = goalParam;
      switcherGoal = goalParam;
      if (styleParam) {
        profile.style = styleParam;
        switcherStyle = styleParam;
        stylePreFilled = true;
      }
      apply(await saveProfile(profile, 'topics'));
      return navigate('topics', true);
    }

    navigate(resume(), true);
  } catch {
    app.innerHTML = '<main class="body loading">Unable to open PodForMe. Reload and try again.</main>';
  }
}

window.addEventListener('pageshow', (event) => {
  if (event.persisted) void openSession();
});
void openSession();
