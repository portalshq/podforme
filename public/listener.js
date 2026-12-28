import { esc, showCard, episodeList, player, sourceList } from './episodes.js';
import { TOPICS } from '/editorial.mjs';

export function topicLabels(ids) {
  return ids.map(id => TOPICS.find(topic => topic.id === id).label).join(' · ');
}

export function listener(library, selected) {
  const { show, episodes, subscription, nextDelivery } = library;
  const current = episodes.find((ep) => ep.id === selected && ep.audio) || episodes.find((ep) => ep.audio);
  const saved = episodes.filter((ep) => ep.saved);
  const latest = episodes[0];
  const upcoming = show.episodes
    .map((ep, index) => ({ ...ep, number: index + 1 }))
    .filter((ep) => !episodes.some((done) => done.title === ep.title));
  return `<main class="container listener">
    <div class="library-nav">
      <h1 class="heading">My show</h1>
      <nav>${subscription.gift ? '' : '<button class="body link-button" data-act="billing">Subscription</button>'}
        <button class="body link-button" data-act="logout">Sign out</button>
      </nav>
    </div>
    <div class="library-layout">
      <div>
        ${showCard({ ...show, episodes }, 'My episodes', current?.id)}
        ${saved.length ? episodeList({ cover: show.cover, episodes: saved }, 'Saved episodes', current?.id) : ''}
        ${upcoming.length ? episodeList({ cover: show.cover, episodes: upcoming }, 'Coming up') : ''}
      </div>
      <aside>
        <div class="primary-card listening">
          ${
            current
              ? `${player(current, true)}
            <p class="body">${esc(current.description)}</p>
            <div class="feedback" role="group" aria-label="Episode feedback">
              ${['More like this', 'Less like this', 'Save']
                .map((text, i) => {
                  const value = ['more', 'less', 'save'][i];
                  const active = value === 'save' ? current.saved : current.feedback === value;
                  return `<button class="body button secondary small" aria-pressed="${!!active}" data-act="feedback" data-value="${value}">${value === 'save' && active ? 'Saved' : text}</button>`;
                })
                .join('')}
            </div>`
              : `<h2 class="heading">Your first episode</h2>
              ${player({ ...show.episodes[0], id: 'personal-preview', preview: true, audio: show.audio, sources: show.sources })}`
          }
          <div class="body episode-update" role="status">
            ${
              latest?.status === 'failed'
                ? '<p>We couldn’t finish this episode.</p><button class="body button small" data-act="retry-episode">Retry episode</button>'
                : latest?.status === 'generating'
                  ? '<p>Preparing your full episode. You can listen to the preview while it’s being made.</p>'
                  : ''
            }
          </div>
          <div class="research-sources">
            ${latest?.status === 'generating' ? sourceList(latest.sources, 'Research for your next episode') : ''}
          </div>
        </div>
        ${library.topics ? `<section class="routine-card">
          <h2 class="heading">Your topics</h2>
          <p class="body library-topics">${esc(topicLabels(library.topics.ids))}</p>
          <button class="body link-button" data-act="edit-topics" ${library.topics.canEdit ? '' : 'hidden'}>Edit topics</button>
          <p class="body topic-status" role="status"></p>
        </section>` : ''}
        <section class="routine-card">
          <h2 class="heading">${subscription.gift ? 'Gift ends' : subscription.cancelAt ? 'Subscription ends' : 'Next episode'}</h2>
          <p class="body">${esc(subscription.cancelAt || nextDelivery)}</p>
          <div class="subscription-actions">
            ${!subscription.gift && !subscription.cancelAt ? '<button class="body link-button" data-act="cancel-subscription">Cancel subscription</button>' : ''}
            <button class="body link-button" data-act="privacy">Privacy and data</button>
          </div>
        </section>
      </aside>
    </div>
    <div class="body live-error" role="alert"></div>
  </main>`;
}
