export const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[char],
  );

const art = {
  ahead: 'rail',
  career: 'facade',
  learn: 'ridge',
  explore: 'observatory',
  decide: 'prism',
  inspire: 'silk',
  lesson: 'book',
  briefing: 'orbit',
  story: 'poppy',
  'deep-dive': 'wave',
  perspective: 'crystal',
  Business: 'facade',
  Technology: 'sphere',
  Finance: 'clockwork',
  Science: 'eclipse',
  Humanities: 'book',
  Society: 'fold',
  Learning: 'ridge',
  Culture: 'silk',
  Lifestyle: 'poppy',
  World: 'ripples',
};
export function artwork(key, cls = 'cover') {
  const image = art[key] || key;
  return `<img class="${cls}" alt="" src="/media/covers/${esc(image)}.webp" width="305" height="305">`;
}

import { SAMPLE_SHOWS } from './sample-shows.js';

export const SWITCHER_GOALS = [
  { id: 'decide', label: 'Make better decisions' },
  { id: 'learn', label: 'Learn and master a skill' },
  { id: 'ahead', label: 'Stay informed' },
];

export const SWITCHER_STYLES = [
  { id: 'clear', label: 'Clear and concise' },
  { id: 'story', label: 'Story-driven' },
  { id: 'analytical', label: 'Analytical' },
  { id: 'conversational', label: 'Conversational' },
];

const legacySampleMatrix = {
  decide: {
    clear: {
      showName: 'The Timekeepers',
      title: 'Why Bristol needed two minute hands',
      topics: ['History', 'Decision-making'],
      cover: 'clockwork',
      duration: 5,
      whyItFits: 'Cuts straight to the coordination tradeoff behind every missed deadline—zero fluff.',
      audio: '/media/railway-time.mp3',
    },
    story: {
      showName: 'The Timekeepers',
      title: 'The missed train that standardized a country',
      topics: ['History', 'Systems'],
      cover: 'rail',
      duration: 10,
      whyItFits: 'Turns a 19th-century railway bottleneck into a memorable story about alignment.',
      audio: '/media/railway-time.mp3',
    },
    analytical: {
      showName: 'The Decision Desk',
      title: 'The hidden cost of a five-minute meeting',
      topics: ['Economics', 'Productivity'],
      cover: 'prism',
      duration: 10,
      whyItFits: 'Weighs opportunity cost, coordination tax, and competing models side by side.',
      audio: '/media/editorial-sample.mp3',
    },
    conversational: {
      showName: 'Second Clock',
      title: 'When a team actually needs a second clock',
      topics: ['Leadership', 'Design'],
      cover: 'orbit',
      duration: 10,
      whyItFits: 'Talks through messy real-world tradeoffs like a sharp colleague over coffee.',
      audio: '/media/editorial-sample.mp3',
    },
  },
  ahead: {
    clear: {
      showName: 'Signal Before Noise',
      title: 'Three shifts in AI agents that matter this week',
      topics: ['Artificial intelligence', 'Markets'],
      cover: 'sphere',
      duration: 5,
      whyItFits: 'Distills a week of crowded headlines into three concrete changes in five minutes.',
      audio: '/media/editorial-sample.mp3',
    },
    story: {
      showName: 'Behind the Dispatch',
      title: 'How one strait redrew a global shipping lane',
      topics: ['Geopolitics', 'Energy'],
      cover: 'ripples',
      duration: 10,
      whyItFits: 'Follows a single cargo route to make a complex global story stick.',
      audio: '/media/railway-time.mp3',
    },
    analytical: {
      showName: 'The Daily Brief',
      title: 'Why an economic indicator is not an explanation',
      topics: ['Economics', 'Data science'],
      cover: 'fold',
      duration: 10,
      whyItFits: 'Separates leading signals from headline noise with clear evidence checks.',
      audio: '/media/editorial-sample.mp3',
    },
    conversational: {
      showName: 'Morning Current',
      title: 'What the electricity grid tells us about AI demand',
      topics: ['Energy', 'Technology'],
      cover: 'wave',
      duration: 10,
      whyItFits: 'Unpacks fast-moving infrastructure news in plain, approachable language.',
      audio: '/media/railway-time.mp3',
    },
  },
  career: {
    clear: {
      showName: 'The Next Move',
      title: 'The question that uncovers who can actually say yes',
      topics: ['Sales', 'Negotiation'],
      cover: 'facade',
      duration: 5,
      whyItFits: 'Gives you one crisp framework you can use in your next stakeholder call.',
      audio: '/media/editorial-sample.mp3',
    },
    story: {
      showName: 'Operating Rhythm',
      title: 'The weekly update that silently slowed a team down',
      topics: ['Management', 'Leadership'],
      cover: 'rail',
      duration: 10,
      whyItFits: 'Uses a concrete workplace turning point to show how high-trust teams operate.',
      audio: '/media/railway-time.mp3',
    },
    analytical: {
      showName: 'Leverage Notes',
      title: 'How two investors value the same startup differently',
      topics: ['Venture capital', 'Startups'],
      cover: 'crystal',
      duration: 10,
      whyItFits: 'Breaks down incentives, underwriting assumptions, and strategic leverage.',
      audio: '/media/editorial-sample.mp3',
    },
    conversational: {
      showName: 'Work in Progress',
      title: 'Why the last person to speak changes a meeting',
      topics: ['Leadership', 'Psychology'],
      cover: 'observatory',
      duration: 10,
      whyItFits: 'Feels like a candid debrief with a mentor who has run the room before.',
      audio: '/media/railway-time.mp3',
    },
  },
  learn: {
    clear: {
      showName: 'Practice Notes',
      title: 'Why recalling an idea beats rereading it twice',
      topics: ['Learning how to learn', 'Psychology'],
      cover: 'ridge',
      duration: 5,
      whyItFits: 'Focuses on one repeatable mental drill you can practice today in five minutes.',
      audio: '/media/editorial-sample.mp3',
    },
    story: {
      showName: 'Craft & Repetition',
      title: 'How a swimmer learned to move faster with less effort',
      topics: ['Fitness', 'Education'],
      cover: 'wave',
      duration: 10,
      whyItFits: 'Illustrates deliberate practice through a vivid story of physical mastery.',
      audio: '/media/railway-time.mp3',
    },
    analytical: {
      showName: 'First Principles Daily',
      title: 'How changing the first sentence rewires an argument',
      topics: ['Writing', 'Critical thinking'],
      cover: 'book',
      duration: 10,
      whyItFits: 'Dissects cause and effect so you understand why a technique works.',
      audio: '/media/editorial-sample.mp3',
    },
    conversational: {
      showName: 'Daily Reps',
      title: 'What a two-second pause does in a live presentation',
      topics: ['Public speaking', 'Communication'],
      cover: 'poppy',
      duration: 10,
      whyItFits: 'Coaches you through a practical skill without sounding like a textbook.',
      audio: '/media/railway-time.mp3',
    },
  },
  explore: {
    clear: {
      showName: 'A Closer Look',
      title: 'What a train station reveals about a city’s history',
      topics: ['Architecture', 'Travel'],
      cover: 'observatory',
      duration: 5,
      whyItFits: 'Hands you one sharp lens that makes everyday places immediately more interesting.',
      audio: '/media/railway-time.mp3',
    },
    story: {
      showName: 'Hidden Mechanics',
      title: 'How an octopus changes color in a fraction of a second',
      topics: ['Biology', 'Nature'],
      cover: 'eclipse',
      duration: 10,
      whyItFits: 'Pulls you into a surprising natural mystery with cinematic detail.',
      audio: '/media/editorial-sample.mp3',
    },
    analytical: {
      showName: 'Systems of Wonder',
      title: 'Why two blocks in the same city feel worlds apart',
      topics: ['Climate', 'Architecture'],
      cover: 'prism',
      duration: 10,
      whyItFits: 'Connects urban physics, data, and design into one coherent explanation.',
      audio: '/media/railway-time.mp3',
    },
    conversational: {
      showName: 'Curious Company',
      title: 'What a grocery receipt tells us about 100 years ago',
      topics: ['History', 'Economics'],
      cover: 'book',
      duration: 10,
      whyItFits: 'Explores unexpected rabbit holes with warmth and zero pretension.',
      audio: '/media/editorial-sample.mp3',
    },
  },
  inspire: {
    clear: {
      showName: 'Spark & Frame',
      title: 'What changes when a photographer takes one step back',
      topics: ['Photography', 'Design'],
      cover: 'silk',
      duration: 5,
      whyItFits: 'Delivers one memorable creative shift in the time it takes to brew coffee.',
      audio: '/media/editorial-sample.mp3',
    },
    story: {
      showName: 'The Story Behind It',
      title: 'How an editor changed a film scene without touching a word',
      topics: ['Film', 'Storytelling'],
      cover: 'poppy',
      duration: 10,
      whyItFits: 'Lets a rich creative story unfold with tension, craft, and an earned payoff.',
      audio: '/media/railway-time.mp3',
    },
    analytical: {
      showName: 'Anatomy of Taste',
      title: 'Why a single rest changes the rhythm of a whole phrase',
      topics: ['Music', 'Creativity'],
      cover: 'crystal',
      duration: 10,
      whyItFits: 'Shows the hidden architecture behind art and performances that stay with you.',
      audio: '/media/editorial-sample.mp3',
    },
    conversational: {
      showName: 'Evening Signal',
      title: 'Why a blank page is harder than a tight creative brief',
      topics: ['Creativity', 'Books'],
      cover: 'silk',
      duration: 10,
      whyItFits: 'Unwinds your evening with thoughtful, energizing stories that spark ideas.',
      audio: '/media/railway-time.mp3',
    },
  },
};

// Other goals remain available to the personalized show preview.
export const SAMPLE_MATRIX = {
  ...legacySampleMatrix,
  ...Object.fromEntries(Object.entries(SAMPLE_SHOWS).map(([goal, show]) => [
    goal,
    Object.fromEntries(Object.entries(show.styles).map(([style, episode]) => [style, {
      ...episode, showName: show.name, topic: show.topic, premise: show.premise,
      topics: show.tags, cover: show.cover, duration: 10,
      audio: `/media/sampler/${goal}-${style}.mp3`,
    }])),
  ])),
};

export const GOAL_REVIEWS = {
  decide: {
    author: 'Maya R.',
    context: 'Listens on her morning walk',
    quote:
      'I used to save ten articles a day and read none of them. Hearing one ten-minute episode tailored to the tradeoffs I’m actually making at work is the first habit that stuck past week two.',
    badge: 'Early access listener · Make better decisions',
  },
  ahead: {
    author: 'Daniel K.',
    context: 'Listens with morning coffee',
    quote:
      'Instead of doomscrolling four newsletters before 8 AM, I get one calm ten-minute briefing that actually connects what changed in AI and markets to my work.',
    badge: 'Early access listener · Stay informed',
  },
  career: {
    author: 'Priya S.',
    context: 'Product lead · Commutes by train',
    quote:
      'Two episodes on stakeholder alignment gave me the exact framing I used in a quarterly review. It feels like a private research team for my commute.',
    badge: 'Early access listener · Advance professionally',
  },
  learn: {
    author: 'Tomás V.',
    context: 'Listens before his morning run',
    quote:
      'Every episode builds on yesterday instead of resetting to 101. Ten minutes a day turned a topic I kept putting off into something I can explain clearly.',
    badge: 'Early access listener · Learn and master a skill',
  },
  explore: {
    author: 'Hannah L.',
    context: 'Listens while walking the dog',
    quote:
      'I picked history, architecture, and biology and somehow it finds connections I never would have searched for. It’s the best ten minutes of my day.',
    badge: 'Early access listener · Explore new interests',
  },
  inspire: {
    author: 'Devon M.',
    context: 'Listens while winding down at 6 PM',
    quote:
      'Zero filler, zero shouting hosts—just one surprising, well-crafted story that leaves me with something worth bringing up at dinner.',
    badge: 'Early access listener · Be entertained and inspired',
  },
};

export const LISTENER_CLIPS = [
  {
    id: 'clip-commuter',
    role: 'Morning commuter',
    name: 'Elena · 7:40 AM train',
    caption: '“Wait—that five-minute meeting breakdown actually solved a roadmap debate I had at 10 AM.”',
    takeaway: 'Swapped 3 newsletters for one 10-min show',
    cover: 'rail',
    audio: '/media/railway-time.mp3',
  },
  {
    id: 'clip-runner',
    role: 'Trail runner',
    name: 'Marcus · 6:30 AM loop',
    caption: '“I finished a 3-mile run and actually remembered the whole mental model—because it used a real story.”',
    takeaway: 'Story-driven · History & Decision-making',
    cover: 'ridge',
    audio: '/media/editorial-sample.mp3',
  },
  {
    id: 'clip-founder',
    role: 'Startup founder',
    name: 'Nadia · Between calls',
    caption: '“I typed my pricing problem into the prompt and Episode 1 hit the exact tradeoff I was stuck on.”',
    takeaway: 'Analytical · Startups & Negotiation',
    cover: 'facade',
    audio: '/media/editorial-sample.mp3',
  },
  {
    id: 'clip-walker',
    role: 'Evening walker',
    name: 'Sam · 6:15 PM walk',
    caption: '“Finally something smart to listen to that doesn’t feel like homework or two hosts rambling for an hour.”',
    takeaway: 'Conversational · Science & Culture',
    cover: 'observatory',
    audio: '/media/railway-time.mp3',
  },
];

export function resolveSwitcher(goalId, styleId) {
  const goal = SWITCHER_GOALS.some((entry) => entry.id === goalId) ? goalId : 'decide';
  const style = SAMPLE_MATRIX[goal][styleId] ? styleId : 'clear';
  const item = SAMPLE_MATRIX[goal][style];
  const episode = {
    id: `switcher-${goal}-${style}`,
    title: item.title,
    topics: item.topics,
    audio: item.audio,
    preview: true,
  };
  return { goal, style, item, episode };
}

export function switcherEpisode(goalId, styleId) {
  const { item, episode, style } = resolveSwitcher(goalId, styleId);
  const label = SWITCHER_STYLES.find((entry) => entry.id === style).label;
  return `<div class="switcher-detail">
    <section class="switcher-episode" aria-label="Episode teaser">
      <h3 class="heading switcher-episode-title">${esc(episode.title)}</h3>
      <!--<p class="body meta">${esc(item.voice)}</p>-->
      ${player(episode)}
    </section>
    <section class="switcher-episode-list" aria-label="Current episode">
      <h3 class="heading">Current episode</h3>
        <button type="button" class="switcher-episode-button" data-act="sample-episode">
          ${artwork(item.cover, 'switcher-episode-art')}
          <span class="episode-copy">
            <span class="heading">${esc(episode.title)}</span>
            <span class="body meta">${esc(item.topics.join(' · '))}</span>
          </span>
          <span class="body episode-status">Preview</span>
        </button>
    </section>
  </div>`;
}

export function switcherPreview(goalId, styleId) {
  const { item } = resolveSwitcher(goalId, styleId);
  return `<div class="show-identity">
      ${artwork(item.cover)}
      <div>
        <h3 class="heading">${esc(item.showName)}</h3>
        <div class="tag-row">
          ${item.topics.map((tag) => `<span class="body tag-chip">${esc(tag)}</span>`).join('')}
        </div>
        <p class="body why-fits">${esc(item.premise)}</p>
      </div>
    </div>
    <div data-switcher-episode>${switcherEpisode(goalId, styleId)}</div>`;
}

export function sampleSwitcher(goalId, styleId) {
  const { goal, style } = resolveSwitcher(goalId, styleId);
  return `<section id="sample" class="sample-switcher" aria-label="Interactive sample show switcher">
    <div class="switcher-head">
      <h2 class="heading">Hear how PodForMe sounds</h2>
      <p class="body meta">Switch goal and presentation style to hear a real preview clip.</p>
    </div>
    <div class="switcher-pills" role="tablist" aria-label="Sample goals">
      ${SWITCHER_GOALS.map(
        (g) => `<button type="button" role="tab" class="body switcher-pill" data-act="switch-goal" data-value="${g.id}" aria-selected="${g.id === goal}">${esc(g.label)}</button>`,
      ).join('')}
    </div>
    <div class="primary-card switcher-card">
      <div class="switcher-preview" data-switcher-preview data-goal="${goal}">
        ${switcherPreview(goal, style)}
      </div>
      <div class="switcher-footer">
        <div class="style-pills" role="tablist" aria-label="Presentation style">
          ${SWITCHER_STYLES.map(
            (s) => `<button type="button" role="tab" class="body style-pill" data-act="switch-style" data-value="${s.id}" aria-selected="${s.id === style}">${esc(s.label)}</button>`,
          ).join('')}
        </div>
        <button type="button" class="body button" data-act="build-like-this" data-goal="${goal}" data-style="${style}">Build a show like this →</button>
      </div>
      <div class="body live-error" role="alert"></div>
    </div>
  </section>`;
}

export function listenerClipsSection() {
  return `<section class="clips-section" aria-label="Listener reactions">
    <div class="switcher-head">
      <h2 class="heading">How listeners use their 10 minutes</h2>
      <p class="body meta">Tap unmute on any clip to hear the style of takeaway listeners react to.</p>
    </div>
    <div class="clips-grid">
      ${LISTENER_CLIPS.map(
        (clip) => `<article class="clip-card" data-clip-id="${clip.id}">
          <div class="clip-media">
            ${artwork(clip.cover, 'clip-bg')}
            <div class="clip-scrim"></div>
            <div class="clip-top">
              <span class="body clip-role">${esc(clip.role)}</span>
              <button type="button" class="body clip-unmute" data-act="clip-toggle" data-value="${clip.id}" aria-pressed="false">Unmute clip</button>
            </div>
            <div class="clip-captions">
              <p class="body clip-quote">${esc(clip.caption)}</p>
              <p class="body clip-meta">${esc(clip.name)} · ${esc(clip.takeaway)}</p>
            </div>
            <audio class="clip-audio" preload="none" src="${esc(clip.audio)}" data-clip-audio="${clip.id}"></audio>
          </div>
        </article>`,
      ).join('')}
    </div>
  </section>`;
}

export const sampleShow = {
  name: 'The Timekeepers',
  description:
    'How a city clock, a railway timetable and a missed meeting can teach us to make better decisions at work.',
  cover: 'clockwork',
  duration: 10,
  episodes: [
    {
      title: 'Why Bristol needed two minute hands',
      topics: ['History', 'Decision-making'],
      audio: '/media/railway-time.mp3',
      id: 'sample',
      preview: true,
    },
    { title: 'The engineer who put time on a wire', topics: ['Technology', 'History'] },
    { title: 'Who gets to set the deadline?', topics: ['Management', 'Negotiation'] },
    { title: 'The hidden cost of a five-minute meeting', topics: ['Economics', 'Productivity'] },
    { title: 'When a team needs a second clock', topics: ['Leadership', 'Design'] },
  ],
};

export function identity(show) {
  return `<div class="show-identity">
    ${artwork(show.cover)}
    <div><h2 class="heading">${esc(show.name)}</h2>
      <p class="body">${esc(show.description)}</p>
      <p class="body meta">Daily · ${show.duration} minutes</p>
    </div>
  </div>`;
}

function episodeArt(cover, number) {
  return `<span class="episode-art" role="img" aria-label="Episode ${number}">
    ${artwork(cover, 'thumbnail')}
    <span class="heading episode-number">${number}</span>
  </span>`;
}

export function episodeList({ cover, episodes }, title, current = '') {
  return `<section class="episode-list" aria-label="${esc(title)}">
    <h2 class="heading">${esc(title)}</h2>
    ${episodes
      .map((episode, index) => {
        const tag = episode.audio ? 'button' : 'article';
        const action = episode.audio
          ? `type="button" data-act="play" data-value="${esc(episode.id)}" aria-pressed="${current === episode.id}"`
          : '';
        const status = episode.preview
          ? 'Preview'
          : episode.status === 'failed'
            ? 'Retry'
            : episode.status === 'generating'
              ? 'Preparing'
              : episode.minutes
                ? episode.minutes + ' min'
                : episode.date || '';
        return `<${tag} ${action} class="episode-row">
        ${episodeArt(cover, episode.number ?? index + 1)}
        <span class="episode-copy"><span class="heading">${esc(episode.title)}</span>
          <span class="body">${esc(episode.topics.join(' · '))}</span>
        </span>
        ${status ? `<span class="body episode-status">${esc(status)}</span>` : ''}
      </${tag}>`;
      })
      .join('')}
  </section>`;
}

export function showCard(show, heading, current) {
  return `<div class="primary-card show-card">${identity(show)}
    ${episodeList(show, heading, current)}
  </div>`;
}

function audioElement(episode, controls = 'controls') {
  return `<audio class="tracked-audio" id="preview-player" ${controls} controlsList="nodownload noplaybackrate" preload="metadata"
    data-media-id="${esc(episode.id)}" src="${esc(episode.audio)}" aria-label="Play ${esc(episode.title)}"></audio>`;
}

export function sourceList(sources, label = 'Sources') {
  if (!sources?.length) return '';
  return `<details class="source-list body">
    <summary>${label} (${sources.length})</summary>
    <ul>
      ${sources.map(({ title, url }) => {
        const host = new URL(url).hostname;
        return `<li><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">
          ${esc(title)} <span aria-hidden="true">↗</span>
          ${title === host ? '' : `<span class="meta body">${esc(host)}</span>`}
        </a></li>`;
      }).join('')}
    </ul>
  </details>`;
}

export function player(episode, listening = false) {
  return `<div class="player">${listening ? `<h2 class="heading">${esc(episode.title)}</h2>` : ''}
    ${audioElement(episode)}
    <p class="body meta">${episode.preview ? 'Audio preview · ' : ''}AI narration</p>
    ${sourceList(episode.sources)}
  </div>`;
}

export function offerPreview(cover, episode) {
  return `<section class="offer-preview" aria-label="Your audio preview">
    <div class="preview-info">
      ${episodeArt(cover, 1)}
      <div>
        <h3 class="heading">${esc(episode.title)}</h3>
      </div>
    </div>
    ${player(episode)}
  </section>`;
}
