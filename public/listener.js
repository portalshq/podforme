import { esc, showCard, episodeList, player, sourceList } from './episodes.js';
import { TOPICS } from '/editorial.mjs';

export function topicLabels(ids) {
  return ids.map(id => TOPICS.find(topic => topic.id === id).label).join(' · ');
}

export function giftCard(advocacy, current) {
  if (!advocacy?.available || !advocacy.eligible || advocacy.used >= advocacy.limit || current?.feedback !== 'more') return '';
  return `<section class="routine-card gift-card">
    <p class="body meta">Gift 14 Days</p>
    <h2 class="heading">Know someone working on the same skill?</h2>
    <p class="body">Share this 30-second coaching clip. When they build their own plan and finish two sessions, you both get a free month at our standard rate.</p>
    <p class="body meta">You each qualify after two sessions or a paid subscription. Limit of ${advocacy.limit} free months per year. Unique email and verified device or payment method required.</p>
    <button class="body button secondary" data-act="share-clip" data-value="${esc(current.id)}">Share clip &amp; gift 14 days</button>
  </section>`;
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
      <h1 class="heading">My coaching</h1>
      <nav>${subscription.gift ? '' : '<button class="body link-button" data-act="billing">Subscription</button>'}
        <button class="body link-button" data-act="logout">Sign out</button>
      </nav>
    </div>
    <div class="library-layout">
      <div>
        ${showCard({ ...show, episodes }, 'My sessions', current?.id)}
        <details class="delivery-accordion rename-show">
          <summary class="body">Rename plan</summary>
          <form id="rename-show" class="field">
            <label class="body" for="show-name">Plan title</label>
            <input class="body" id="show-name" name="title" required maxlength="60" value="${esc(show.name)}">
            <button type="submit" class="body button">Save title</button>
            <p class="body meta" role="status"></p>
          </form>
        </details>
        ${saved.length ? episodeList({ cover: show.cover, episodes: saved }, 'Saved sessions', current?.id) : ''}
        ${upcoming.length ? episodeList({ cover: show.cover, episodes: upcoming }, 'Up next in your syllabus') : ''}
      </div>
      <aside>
        <div class="primary-card listening">
          ${
            current
              ? `${player(current, true)}
            <p class="body">${esc(current.description)}</p>
            <p class="body meta feedback-hint">Rate this session to calibrate tomorrow’s syllabus:</p>
            <div class="feedback" role="group" aria-label="Session feedback">
              ${['Useful', 'Skip', 'Save']
                .map((text, i) => {
                  const value = ['more', 'less', 'save'][i];
                  const active = value === 'save' ? current.saved : current.feedback === value;
                  return `<button class="body button secondary small" aria-pressed="${!!active}" data-act="feedback" data-value="${value}">${value === 'save' && active ? 'Saved' : text}</button>`;
                })
                .join('')}
            </div>
            <button class="body link-button" data-act="share-episode" data-value="${esc(current.id)}">Share a 1-minute clip</button>`
              : `<h2 class="heading">Session 1 preview</h2>
              ${player({ ...show.episodes[0], id: 'personal-preview', preview: true, audio: show.audio, actionPrompt: show.actionPrompt, sources: show.sources })}`
          }
          <div class="body episode-update" role="status">
            ${
              latest?.status === 'failed'
                ? '<p>We couldn’t finish this session.</p><button class="body button small" data-act="retry-episode">Retry session</button>'
                : latest?.status === 'generating'
                  ? '<p>Preparing your full coaching session. You can play Session 1 while it builds.</p>'
                  : ''
            }
          </div>
          <div class="research-sources">
            ${latest?.status === 'generating' ? sourceList(latest.sources, 'Research for your next session') : ''}
          </div>
        </div>
        ${giftCard(library.advocacy, current)}
        ${library.advocacy?.available && (library.advocacy.eligible || library.advocacy.founding) ? `<section class="routine-card"><h2 class="heading">Your gifts</h2>
          <p class="body">${library.advocacy.activated} activated friends · ${library.advocacy.used} of ${library.advocacy.limit} free months earned in the last year.</p>
          ${library.advocacy.founding ? `<p class="body">Founding Advocate · Permanent rate lock</p>
            <label class="body"><input type="checkbox" data-advocate="voice" ${library.advocacy.perks.voice ? 'checked' : ''} ${library.advocacy.perks.voiceAvailable ? '' : 'disabled'}> Preview voice</label>
            <label class="body"><input type="checkbox" data-advocate="format" ${library.advocacy.perks.format ? 'checked' : ''}> ${esc(library.advocacy.perks.formatName)} format</label>` : ''}
        </section>` : ''}
        ${library.testimonial ? `<section class="routine-card"><h2 class="heading">Your note</h2>
          <p class="body">Your reward is already unlocked. You can optionally publish your recording on the member wall.</p>
          <label class="body"><input type="checkbox" data-publication ${library.testimonial.published ? 'checked' : ''}> I consent to public playback of my recording</label>
          <p class="body"><a href="/wall" target="_blank" rel="noopener">View member wall</a></p></section>` : ''}
        ${library.topics ? `<section class="routine-card">
          <h2 class="heading">Your focus areas</h2>
          <p class="body library-topics">${esc(topicLabels(library.topics.ids))}</p>
          <button class="body link-button" data-act="edit-topics" ${library.topics.canEdit ? '' : 'hidden'}>Edit focus areas</button>
          <p class="body topic-status" role="status"></p>
        </section>` : ''}
        <section class="routine-card">
          <h2 class="heading">${subscription.gift ? 'Gift ends' : subscription.cancelAt ? 'Subscription ends' : 'Next session'}</h2>
          <p class="body">${esc(subscription.cancelAt || nextDelivery)}</p>
          <div class="subscription-actions">
            ${subscription.gift ? '<button class="body link-button" data-act="gift-subscribe">Subscribe at the standard rate</button>' : ''}
            ${!subscription.gift && !subscription.cancelAt ? '<button class="body link-button" data-act="cancel-subscription">Cancel subscription</button>' : ''}
            <button class="body link-button" data-act="privacy">Privacy and data</button>
          </div>
        </section>
      </aside>
    </div>
    <div class="body live-error" role="alert"></div>
  </main>`;
}
