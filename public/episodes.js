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
  const currentEpisode = show.episodes.find((ep) => ep.id === current);
  return `<div class="primary-card show-card">${identity(show)}
    ${currentEpisode ? player(currentEpisode, true) : ''}
    ${episodeList(show, heading, current)}
  </div>`;
}

function audioElement(episode, controls = 'controls') {
  return `<audio class="tracked-audio" id="preview-player" ${controls} preload="metadata"
    data-media-id="${esc(episode.id)}" src="${esc(episode.audio)}" aria-label="Play ${esc(episode.title)}"></audio>`;
}

export function player(episode, listening = false) {
  return `<div class="player">${listening ? `<h2 class="heading">${esc(episode.title)}</h2>` : ''}
    ${audioElement(episode)}
    <p class="body meta">${episode.preview ? 'Audio preview · ' : ''}AI narration</p>
  </div>`;
}

export function offerPreview(cover, episode) {
  return `<section class="offer-preview" aria-label="Your audio preview">
    <div class="preview-info">
      ${episodeArt(cover, 1)}
      <div>
        <h3 class="heading">${esc(episode.title)}</h3>
        <p class="body meta">Audio preview · AI narration</p>
      </div>
      <button class="preview-toggle" type="button" data-act="play" data-value="${esc(episode.id)}" aria-label="Play preview"></button>
    </div>
    ${audioElement(episode, 'hidden')}
    <div class="preview-timeline body">
      <span class="elapsed">0:00</span>
      <input type="range" aria-label="Preview position" min="0" max="0" step="any" value="0" disabled>
      <span class="duration">--:--</span>
    </div>
  </section>`;
}

export function bindOfferPreview(audio) {
  const preview = audio.closest('.offer-preview');
  const toggle = preview.querySelector('.preview-toggle');
  const seek = preview.querySelector('input');
  const elapsed = preview.querySelector('.elapsed');
  const duration = preview.querySelector('.duration');
  const time = (seconds) =>
    Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');

  function updatePosition() {
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    seek.disabled = false;
    seek.max = audio.duration;
    seek.value = audio.currentTime;
    seek.style.setProperty('--played', `${(audio.currentTime / audio.duration) * 100}%`);
    elapsed.textContent = time(audio.currentTime);
    duration.textContent = time(audio.duration);
    seek.setAttribute('aria-valuetext', `${elapsed.textContent} of ${duration.textContent}`);
  }
  function updateButton() {
    const playing = !audio.paused && !audio.ended;
    toggle.classList.toggle('playing', playing);
    toggle.setAttribute('aria-label', playing ? 'Pause preview' : 'Play preview');
  }
  seek.addEventListener('input', () => {
    audio.currentTime = Number(seek.value);
  });
  audio.addEventListener('loadedmetadata', updatePosition);
  audio.addEventListener('timeupdate', updatePosition);
  for (const event of ['play', 'pause', 'ended']) audio.addEventListener(event, updateButton);
  updatePosition();
}
