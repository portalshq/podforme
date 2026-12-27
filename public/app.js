import {
  artwork,
  bindOfferPreview,
  esc,
  episodeList,
  offerPreview,
  sampleShow,
  showCard,
} from './episodes.js';
import { listener, topicLabels } from './listener.js';
import { icons } from './icons.js';
import {
  FUNNEL_STEPS as funnel,
  DEFAULT_PROFILE,
  INITIAL_TOPIC_LIMIT,
  LIBRARY_TOPIC_LIMIT,
  deviceTimeZone,
  TOPICS,
  GOALS,
  FRUSTRATIONS,
  DEPTHS,
  STYLES,
  PRACTICALITY,
  ROUTINES,
  DURATIONS,
  CONCEPTS,
} from '/editorial.mjs';

const app = document.querySelector('#app');
const firstStep = funnel[0];
const routes = {
  motivation: '/',
  generate: '/preview',
  results: '/preview',
  checkout: '/offer',
  activation: '/today',
  login: '/login',
  privacy: '/privacy',
};
const topicsCatalog = TOPICS;

const limits = { topics: INITIAL_TOPIC_LIMIT, frustrations: 4, concepts: 3 };
const mediaMilestones = new Set();

let state;
let profile;
let screen;
let opened;
let saving = false;
let saveTimer;
let pendingSave = Promise.resolve();
let pollTimer;
let topicQuery = '';
let topicDraft;
let selectedEpisode;
let loginEmail;
let testCode;
let generationStart;
let generationStep = 0;

const money = (cents) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);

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
    throw Object.assign(Error(result.error || 'Something went wrong.'), { state: result.state });
  return result;
}

function apply(next) {
  state = next;
  profile = structuredClone(next.profile);
  if (!state.locked) profile.timezone = deviceTimeZone(profile.timezone);
}

async function saveProfile(draft, step) {
  // Older servers store both preference screens under the original taste step.
  const storedStep = step === 'schedule' && !state.editableSteps?.includes(step) ? 'taste' : step;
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
        <div class="hero-copy">
          <!--<h1 class="heading">Imagine how much you could <em>learn</em> in 2027.</h1>-->
          <h1 class="heading">Start 2027 with something better to listen to.</h1>
          <!--<p class="body">Your own daily show, built around your interests and ambitions. Discover useful ideas, master skills and enjoy stories chosen for you.</p>-->
          <!--<p class="body">A <em>personal audio podcast</em> made for the way you think. , follow and understand. Your time. Your topics. Your perspective.</p>-->
          <p class="body">A <em>personal audio podcast</em> made for the way you think. Discover useful ideas, master skills and enjoy stories chosen for you.</p>
          <div class="hero-actions">
            ${button(cta, 'start')}
            ${button('Hear a sample', 'sample', 'button secondary')}
          </div>
          <p class="body note">Free personalized preview · No card required</p>
        </div>
        <div class="hero-image">
          <img src="/media/listener.webp" width="900" height="1125" fetchpriority="high" alt="A listener wearing headphones on a sunlit city street">
        </div>
      </section>
      ${motivation()}
      <section class="proof-grid" aria-label="PodForMe benefits">
        <div><h2 class="heading">${icon('learn')}Learn what matters</h2><p class="body">Choose the subjects and skills you want to focus on this year.</p></div>
        <div><h2 class="heading">${icon('fit')}Fit it to your day</h2><p class="body">Pick a length that fits your commute, walk or lunch break.</p></div>
        <div><h2 class="heading">${icon('better')}Get better every day</h2><p class="body">Tell us what helped you learn and what you want to hear next.</p></div>
      </section>
      <section id="sample" aria-label="Sample show">
        ${showCard(sampleShow, 'Upcoming episodes', sampleShow.episodes[0].id)}
        <div class="body live-error" role="alert"></div>
      </section>
      <section class="bottom-cta">
        <div><h2 class="heading">Make 2027 extraordinary.</h2><p class="body">Choose what you want to learn, then hear a show designed around it.</p></div>
        ${button(cta, 'start')}
      </section>
    </main>${footer()}`;
}

function stepProgress() {
  return `<div class="step-progress">
    <div class="body progress-label"><span></span><span></span></div>
    <div class="progress-track" role="progressbar" aria-label="Show setup" aria-valuemin="0" aria-valuemax="${funnel.length}"><span></span></div>
  </div>`;
}

function frame(content, bottom = '') {
  if (!app.querySelector('.funnel-shell')) {
    app.innerHTML = `<div class="funnel-shell">
      <header class="funnel-head">
        ${button('Back', 'back', 'back')}
        ${stepProgress()}
        ${logo()}
      </header>
      <main class="funnel-main"></main>
      <div class="funnel-bottom">
        <div><div class="body live-error" role="alert"></div><div class="actions"></div></div>
      </div>
    </div>`;
  }
  app.querySelector('.back').hidden = state.locked;
  app.querySelector('main').innerHTML = `<div class="screen-enter">${content}</div>`;
  app.querySelector('.actions').innerHTML = bottom;
  showError('');
}

function updateProgress() {
  const step = funnel.indexOf(screen) + 1;
  const ratio = step / funnel.length;
  const progress = app.querySelector('.progress-track');
  if (!progress) return;
  progress.setAttribute('aria-valuenow', step);
  progress.firstElementChild.style.transform = `scaleX(${ratio})`;
  app.querySelector('.progress-label span').textContent = `Step ${step} of ${funnel.length}`;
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
      ${group === 'concepts' ? artwork(item.id, 'thumbnail') : ''}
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
    case 'frustrations':
      return !!profile.frustrations.length;
    case 'taste':
      return !!(profile.depth && profile.style && profile.practical);
    case 'schedule':
      return !!(profile.routine && profile.time);
    case 'test':
      return !!profile.concepts.length;
    default:
      return true;
  }
}

function nextButton(label = 'Continue') {
  return button(label, 'next', 'button full', !canContinue());
}

function motivation() {
  return `<section id="motivation" aria-labelledby="motivation-heading">
    ${stepProgress()}
    <h2 id="motivation-heading" class="heading" tabindex="-1">What would you like to accomplish in 2027?</h2>
    <p class="body">Choose the goal you’d like your daily show to help you reach.</p>
    ${choices(GOALS, 'goal', 'goal-grid')}
    <div class="body live-error" role="alert"></div>
    <div class="actions">${nextButton('Choose my topics')}</div>
  </section>`;
}

const exampleShows = {
  ahead: ['The Daily Brief', (subject) => `What’s changing in ${subject} this week?`],
  career: ['The Next Move', (subject) => `What could ${subject} teach you about work?`],
  learn: ['Practice Notes', (subject) => `How to explain ${subject} to a beginner`],
  explore: ['A Closer Look', (subject) => `Where does ${subject} show up in everyday life?`],
  decide: ['The Decision Desk', (subject) => `How to weigh conflicting claims about ${subject}`],
  inspire: ['The Story Behind It', (subject) => `The discovery that changed how we think about ${subject}`],
};

function selectedTopics() {
  return profile.topics.map((id) => topicsCatalog.find((item) => item.id === id));
}

function outcome() {
  const goal = GOALS.find((item) => item.id === profile.goal);
  const picks = selectedTopics();
  const [first] = picks;
  const [name, question] = exampleShows[goal.id];
  const episodes = picks.slice(0, 3).map((topic) => ({ title: topic.angle, topics: [topic.label] }));
  if (episodes.length < 3) {
    episodes.push({ title: question(first.label.toLowerCase()), topics: [first.label] });
  }
  if (episodes.length < 3) {
    episodes.push({ title: first.followUp, topics: [first.label] });
  }
  frame(
    `<h1 class="heading">Here’s what your show could sound like.</h1>
    <p class="body">Three episode ideas to help you ${esc(goal.label.toLowerCase())}.</p>
    <div class="primary-card show-card">
      <div class="show-identity">
        ${artwork(first.category)}
        <div><h2 class="heading">${esc(name)}</h2>
          <p class="body">${esc(picks.map((item) => item.label).join(' · '))}</p>
        </div>
      </div>
      ${episodeList({ cover: first.category, episodes }, 'Example episodes')}
    </div>`,
    nextButton(),
  );
}

const sampleCovers = [
  ['Technology', 'AI & technology', 'Technology changing what’s possible'],
  ['Business', 'Business & startups', 'Ideas, markets and what makes companies work'],
  ['Science', 'Science & discovery', 'The discoveries reshaping our understanding'],
  ['Culture', 'Culture & ideas', 'Art, design, books and perspectives'],
];

function topicPicker() {
  const shortLabels = {
    'interactive-entertainment': 'Games and entertainment',
    relationships: 'Relationships',
  };
  const options = topicsCatalog.map((item) => ({
    ...item,
    label: shortLabels[item.id] || item.label,
    desc: item.description,
  }));
  return `<label class="search-field topic-tools">
      <span class="search-icon" aria-hidden="true"></span>
      <input class="body" type="search" id="topic-search" value="${esc(topicQuery)}" placeholder="Search 50+ topics" aria-label="Search 50+ topics">
    </label>
    ${choices(options, 'topics', 'topic-grid')}
    <p class="body no-results" role="status" hidden>Try a different search or clear the search to see all topics.</p>`;
}

function topics() {
  frame(
    `<h1 class="heading">What gets you curious?</h1>
    <p class="body">Choose up to three topics you’d love to hear about regularly.
      <span class="topic-count" role="status">${profile.topics.length} of ${limits.topics} selected</span>
    </p>
    <section class="sample-covers" aria-label="Sample covers">
      ${sampleCovers.map(([cover, title, description]) => `
        <div>
          <div class="sample-cover">${artwork(cover)}<h2 class="heading">${esc(title)}</h2></div>
          <p class="body">${esc(description)}</p>
        </div>`).join('')}
    </section>
    ${topicPicker()}`,
    nextButton('See my example'),
  );
  if (profile.topics.length > INITIAL_TOPIC_LIMIT) showError('Keep up to three topics to continue.');
  filterTopics();
}

function filterTopics() {
  const query = topicQuery.trim().toLowerCase();
  app.querySelector('.topic-grid').scrollTop = 0;
  const rows = app.querySelectorAll('.topic-grid .choice');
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

function frustrations() {
  frame(
    `<h1 class="heading">What makes learning harder right now?</h1>
    <p class="body">This helps PodForMe produce the best content for you. Choose up to four.</p>
    ${choices(FRUSTRATIONS, 'frustrations', 'stack-options frustration-grid')}`,
    nextButton('Show me the solution'),
  );
}

function solution() {
  const picks = selectedTopics();
  const first = picks[0];
  const goal = GOALS.find((item) => item.id === profile.goal);
  const examples = picks.slice(0, 3).map((topic, index) => ({
    title: topic.angle,
    topics: [topic.label],
    minutes: [4, 3, 3][index],
  }));
  if (examples.length === 1) {
    examples[0].minutes = 6;
    examples.push({ title: 'How to put this idea to work', topics: [first.label], minutes: 4 });
  } else if (examples.length === 2) {
    examples[0].minutes = examples[1].minutes = 5;
  }
  const reason = {
    'too-much': 'Start with one question that matters to you.',
    'not-enough-time': 'Fit the day’s best ideas into a single listen.',
    repetitive: 'Hear a fresh argument or a surprising example.',
    discovery: 'Find ideas you’d otherwise miss across different subjects.',
    shallow: 'Hear how the evidence changes the story.',
    inconsistent: 'Pick up where yesterday’s episode left off.',
    prioritize: 'Start with the idea that helps you reach your goal.',
    application: 'Finish with something you can try today.',
    unwind: 'End the day with a story that stays with you.',
  }[profile.frustrations[0]];
  frame(
    `<h1 class="heading">Everything you want to know. One daily show.</h1>
    <p class="body">${esc(reason)} Here’s how your interests could fit into ten minutes.</p>
    <div class="primary-card show-card">
      <div class="show-identity">${artwork(goal.id)}
        <div><h2 class="heading">${esc(goal.label)}</h2>
          <p class="body">${esc(picks.map((item) => item.label).join(' · '))}</p>
        </div>
      </div>
      ${episodeList({ cover: goal.id, episodes: examples }, 'Your daily programming')}
    </div>
    <p class="body follow-up">You’ll choose how much time to spend listening and what kind of stories to hear next.</p>`,
    nextButton('Calibrate my show'),
  );
}

function taste() {
  const groups = [
    ['Depth', DEPTHS, 'depth'],
    ['Presentation style', STYLES, 'style'],
    ['Practical application', PRACTICALITY, 'practical'],
  ];
  frame(
    `<h1 class="heading">How should your show feel?</h1>
    <p class="body">Choose how you want to learn.</p>
    ${groups
      .map(
        ([label, items, group]) => `<section class="taste-section">
      <h2 class="heading">${label}</h2>${choices(items, group)}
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
    <p class="body">Pick an episode length and a time that fits your day.</p>
    <section class="taste-section">
      <h2 class="heading">Episode length</h2>
      ${choices(lengths, 'duration', 'option-grid')}
    </section>
    <div class="field"><label class="body" for="routine">Listening routine</label>
      <select class="body" id="routine" aria-describedby="routine-description">
        <option value="">Choose a routine</option>
        ${ROUTINES.map((item) => `<option value="${item.id}" ${profile.routine === item.id ? 'selected' : ''}>${esc(item.label)}</option>`).join('')}
      </select>
      <span class="body meta" id="routine-description">${esc(routine?.desc)}</span>
    </div>
    <div class="field"><label class="body" for="time">Preferred time</label>
      <input class="body" id="time" type="time" required value="${esc(profile.time)}">
    </div>`,
    nextButton('Test my preferences'),
  );
}

function testPreferences() {
  const concepts = CONCEPTS.map((item) => ({ ...item, label: item.title }));
  frame(
    `<h1 class="heading">Which episode would you actually listen to?</h1>
    <p class="body">Choose up to three.</p>
    ${choices(concepts, 'concepts')}`,
    `<p class="body action-note">We’ll use these choices to create your show. Check your answers before you continue.</p>
    ${nextButton('Generate my show')}`,
  );
}

const stages = [
  'Preparing your listening profile',
  'Researching and writing your episodes',
  'Producing your audio preview',
];

function generate() {
  if (state.preview.status === 'failed') {
    frame(
      `<h1 class="heading">We couldn’t finish your show.</h1>
      <p class="body">${esc(state.preview.error)}</p>`,
      button('Try again', 'retry', 'button full'),
    );
    return;
  }
  generationStart = performance.now();
  generationStep = 0;
  frame(`<div class="generation-stage">
    <h1 class="heading">Creating your show</h1>
    <p class="body">You can return on this browser to check your progress.</p>
    <div class="primary-card generation-list body" role="status">
      ${stages.map((label) => `<div><span class="marker" aria-hidden="true"></span>${label}</div>`).join('')}
    </div>
  </div>`);
  updateGeneration();
}

function updateGeneration() {
  const elapsed = performance.now() - generationStart;
  const actual = state.preview.status === 'ready' ? 3 : state.preview.stage;
  if (actual > generationStep && elapsed >= 1000) {
    generationStep++;
    generationStart = performance.now();
  }
  if (generationStep === 3) return navigate(state.step, true);
  app.querySelectorAll('.generation-list > div').forEach((row, index) => {
    const status = index < generationStep ? 'done' : index === generationStep ? 'working' : 'waiting';
    if (row.dataset.status !== status) row.dataset.status = status;
  });
  if (actual > generationStep) {
    pollTimer = setTimeout(updateGeneration, Math.max(0, 1000 - (performance.now() - generationStart)));
  } else {
    pollTimer = setTimeout(refreshPreview, 1000);
  }
}

function previewEpisode() {
  return {
    ...state.preview.content.episodes[0],
    id: 'personal-preview',
    preview: true,
    audio: state.preview.audio,
  };
}

function results() {
  const show = state.preview.content;
  const episode = previewEpisode();
  frame(
    `
    <h1 class="heading">Meet your daily show.</h1>
    ${showCard(
      { ...show, episodes: [episode, ...show.episodes.slice(1)] },
      'Your upcoming episodes',
      episode.id,
    )}`,
    button('Make this my daily show', 'checkout', 'button full'),
  );
}

function checkout() {
  const routine = ROUTINES.find((item) => item.id === profile.routine);
  const amount = money(state.offer.price_cents);
  const show = state.preview.content;
  frame(`<h1 class="heading offer-title">Make 2027 extraordinary.</h1>
    <p class="body">Make ${esc(show.name)} part of your ${esc(routine.label.toLowerCase())} routine.</p>
    <section class="primary-card checkout-card">
      <h2 class="heading checkout-price">${amount}<span class="body"> / month</span></h2>
      <p class="body">${state.offer.mobileTest ? 'Test checkout. No payment will be taken.' : 'Billed monthly starting today. Cancel anytime.'}</p>
      ${offerPreview(show.cover, previewEpisode())}
      <ul class="body benefit-list">
        <li>One new ${profile.duration}-minute episode each day</li>
        <li>Personalized research and narration</li>
        <li>Feedback that shapes future episodes</li>
        <li>Your private listening library</li>
      </ul>
      ${button('Continue to checkout', 'pay', 'button full')}
      <p class="body note">${state.offer.mobileTest ? 'Your test sign-in code will appear on the next screen.' : 'After payment, sign in with the email you use at checkout.'}</p>
    </section>`);
}

function testCheckout() {
  frame(`<h1 class="heading">Test checkout</h1>
    <section class="primary-card checkout-card">
      <h2 class="heading">${esc(state.preview.content.name)}</h2>
      <p class="body">${money(state.offer.price_cents)} per month</p>
      <p class="body">Simulate a successful subscription. No card or payment is required.</p>
      ${button('Complete test checkout', 'confirm-test', 'button full')}
      ${button('Return to offer', 'cancel-test', 'link-button')}
    </section>`);
  app.querySelector('.back').hidden = false;
  app.querySelector('.back').dataset.act = 'cancel-test';
}

function login() {
  const email = state.paymentEmail || loginEmail || '';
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
            : '<div class="field"><label class="body" for="email">Email address</label><input class="body" id="email" name="email" type="email" autocomplete="email" maxlength="254" required></div>'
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
    ${topicPicker()}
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
    <p class="body">Your choices and preview are saved in a private session on this browser. After checkout, we use your payment email for sign-in and account access.</p>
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
  frustrations,
  solution,
  taste,
  schedule,
  test: testPreferences,
  generate,
  results,
  checkout,
  activation,
  privacy,
};

function showGoals() {
  const section = app.querySelector('#motivation');
  section.scrollIntoView({ block: 'start' });
  section.querySelector('h2').focus({ preventScroll: true });
}

function navigate(next, replace = false) {
  clearTimeout(pollTimer);
  topicDraft = undefined;
  if (next === 'landing') next = firstStep;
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
  if (showSample) app.querySelector('#sample').scrollIntoView();
  else if (focusGoals) showGoals();
  else window.scrollTo({ top: 0, behavior: 'instant' });
  if (next !== firstStep) {
    const heading = app.querySelector('h1');
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
  eventStep('page_viewed');
  if (funnel.includes(screen)) eventStep('funnel_step_viewed');
  if (next === 'checkout') track('offer_viewed');
  if (next === 'results') track('preview_viewed', { preview_id: state.preview.id });
}

function resume() {
  if (location.pathname === '/privacy') return 'privacy';
  if (state.library) return 'activation';
  if (location.pathname === '/login') return 'login';
  if (state.locked) return state.step;
  if (state.legacy || ['/', '/sample'].includes(location.pathname)) return firstStep;
  if (location.pathname === '/today') return 'login';
  if (state.step === 'taste' && !state.editableSteps?.includes('schedule') && history.state?.screen === 'schedule') {
    return 'schedule';
  }
  return state.step;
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
    if (mediaId === 'personal-preview') media.preview_id = state.preview.id;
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
        // Keep newer edits and the current input caret while the previous draft is in flight.
        state = await saveProfile(draft, step === firstStep ? state.step : step);
      })
      .catch(handleError);
  }, 250);
}

function updateContinue() {
  const next = app.querySelector('[data-act="next"]');
  if (next) next.disabled = !canContinue();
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
      showError(`Choose up to ${limit} ${group === 'concepts' ? 'episodes' : group}.`, scope);
      return;
    }
    element.setAttribute('aria-pressed', String(index === -1));
    if (group === 'topics')
      scope.querySelector('.topic-count').textContent = `${selected.length} of ${limit} selected`;
  } else {
    if (String(selected) === value) return;
    app.querySelector(`[data-group="${group}"][aria-pressed="true"]`)?.setAttribute('aria-pressed', 'false');
    element.setAttribute('aria-pressed', 'true');
    profile[group] = group === 'duration' ? Number(value) : value;
  }
  if (group === 'topics' && topicDraft) {
    showError('', scope);
    scope.querySelector('[data-act="save-topics"]').disabled = !selected.length;
    return;
  }
  showError(group === 'topics' && selected.length > limit ? 'Keep up to three topics to continue.' : '');
  updateContinue();
  saveDraft();
}

async function transition(action) {
  if (saving) return;
  if (action === 'start' && screen === firstStep && !hasProgress()) return showGoals();
  saving = true;
  clearTimeout(saveTimer);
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
      const result =
        next === 'generate'
          ? await api('/api/preview', { profile, revision: state.revision })
          : await saveProfile(profile, next);
      eventStep(action === 'back' ? 'funnel_step_back' : 'funnel_step_completed');
      if (next === 'generate') eventStep('funnel_completed');
      apply(result);
      navigate(state.step);
    } else if (action === 'retry') {
      apply(await api('/api/preview', {}));
      navigate(state.step, true);
    } else if (action === 'checkout') {
      apply(await api('/api/offer', {}));
      navigate(state.step);
    } else if (action === 'pay') {
      if (state.offer.mobileTest) return testCheckout();
      track('checkout_started');
      const { url } = await api('/api/checkout', {});
      location.assign(url);
    } else if (action === 'cancel-test') {
      app.querySelector('.back').dataset.act = 'back';
      navigate('checkout', true);
    } else if (action === 'confirm-test' && state.offer.mobileTest) {
      track('checkout_started');
      const { url } = await api('/api/checkout', {});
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
  if (['start', 'next', 'checkout', 'sample', 'retry', 'view-results'].includes(act)) {
    track('cta_activated', { cta_id: act, step_id: screen });
  }
  if (act === 'choose') return choose(element);
  if (act === 'edit-topics') return editTopics();
  if (act === 'cancel-topics') return element.closest('dialog').close();
  if (act === 'save-topics') return saveTopics();
  if (act === 'sample') {
    track('proof_viewed', { proof_id: 'landing-sample' });
    const sample = app.querySelector('#sample');
    const audio = sample.querySelector('audio');
    sample.scrollIntoView({ block: 'start' });
    audio.focus({ preventScroll: true });
    showError('', sample);
    await audio.play().catch(() => showError('Unable to play this episode. Please try again.', sample));
    return;
  }
  if (act === 'login') return navigate('login');
  if (act === 'play') {
    if (state.library && value !== app.querySelector('audio')?.dataset.mediaId) {
      selectedEpisode = value;
      navigate('activation', true);
    }
    const audio = app.querySelector('audio');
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
    profile[id] = value;
    updateContinue();
    saveDraft();
  }
});

app.addEventListener('change', async (event) => {
  const field = event.target;
  if (field.id === 'routine') {
    const previous = ROUTINES.find((item) => item.id === profile.routine);
    profile.routine = field.value;
    const routine = ROUTINES.find((item) => item.id === field.value);
    app.querySelector('#routine-description').textContent = routine?.desc || '';
    if (routine && (!profile.time || profile.time === (previous?.time ?? DEFAULT_PROFILE.time))) {
      profile.time = routine.time;
      app.querySelector('#time').value = routine.time;
    }
    updateContinue();
    saveDraft();
  } else if (field.id === 'analytics-consent') {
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
  }
  else if (funnel.includes(target) && funnel.indexOf(target) < funnel.indexOf('generate')) {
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
    apply(await api('/api/session' + location.search));
    navigate(resume(), true);
  } catch {
    app.innerHTML = '<main class="body loading">Unable to open PodForMe. Reload and try again.</main>';
  }
}

window.addEventListener('pageshow', (event) => {
  if (event.persisted) void openSession();
});
void openSession();
