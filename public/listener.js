import { esc, showCard, episodeList, player, sourceList } from './episodes.js';
import { TOPICS } from '/editorial.mjs';

const actionIcons = {
  more: '<path d="M7 10v11H3V10h4Zm0 0 5-7c.8-1 2.5-.3 2.3 1l-.8 5H19a2 2 0 0 1 2 2.4l-1.5 7A2 2 0 0 1 17.5 21H7"/>',
  less: '<path d="M7 14V3H3v11h4Zm0 0 5 7c.8 1 2.5.3 2.3-1l-.8-5H19a2 2 0 0 0 2-2.4l-1.5-7A2 2 0 0 0 17.5 3H7"/>',
  save: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4"/>',
};

function actionIcon(name) {
  return `<svg class="action-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${actionIcons[name]}</svg>`;
}

function sessionAction({ icon, label, action, value, pressed, accessibleLabel }) {
  return `<button class="button secondary small"${pressed === undefined ? '' : ` aria-pressed="${pressed}"`}${accessibleLabel ? ` aria-label="${esc(accessibleLabel)}"` : ''} data-act="${esc(action)}" data-value="${esc(value)}">${actionIcon(icon)}<span>${esc(label)}</span></button>`;
}

export function topicEditLabel(topics) {
  return topics.canEdit ? `${esc(topicLabels(topics.ids))(edit)}`
    : `Complete ${topics.required} sessions to unlock topic editing (${Math.min(topics.completed, topics.required)}/${topics.required} completed)`;
}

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
        ${saved.length ? episodeList({ cover: show.cover, episodes: saved }, 'Saved sessions', current?.id) : ''}
        <h2 class="heading"></h2>
        <div class="topic-bar">
          ${subscription.gift ? '<button class="body link-button" data-act="gift-subscribe">Extend your coaching</button>' : ''}
        </div>
        ${upcoming.length ? episodeList({ cover: show.cover, episodes: upcoming }, 
          `${subscription.gift ? 'Gift ends' : subscription.cancelAt ? 'Your subscription ends' : 'Next session'} ${esc(subscription.cancelAt || nextDelivery)}`
        ) : ''}
      </div>
      <aside>
        <div class="primary-card listening">
          ${
            current
              ? `${player(current, true)}
            <p class="body">${esc(current.description)}</p>
            <p class="body meta feedback-hint">Rate this session to improve your coach.</p>
            <div class="feedback" role="group" aria-label="Session feedback">
              ${[
                { text: 'Useful', value: 'more' },
                { text: 'Less like this', value: 'less' },
                // { text: 'Save', value: 'save' },
              ].map(({ text, value }) => {
                  const active = value === 'save' ? current.saved : current.feedback === value;
                  return sessionAction({
                    icon: value, label: value === 'save' && active ? 'Saved' : text,
                    action: 'feedback', value, pressed: !!active,
                  });
                }).join('')}
              ${sessionAction({
                icon: 'share', label: 'Share', action: 'share-episode',
                value: current.id, accessibleLabel: 'Share public 1-minute clip',
              })}
            </div>
            <p class="body meta clip-status" role="status"></p>`
              : `<h2 class="heading">Session 1 preview</h2>
              ${player({ ...show.episodes[0], id: 'personal-preview', preview: true, audio: show.audio, actionPrompt: show.actionPrompt, sources: show.sources })}`
          }
          <div class="body episode-update" role="status">
            ${
              latest?.status === 'failed'
                ? '<p>We couldn’t finish this session.</p><button class="body button small" data-act="retry-episode">Retry session</button>'
                : latest?.status === 'generating'
                  ? '<p>Preparing your next coaching session. You can preview the session while it\'s being prepared.</p>'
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
          <details class="delivery-accordion rename-show">
            <summary class="body">Rename coach</summary>
            <form id="rename-show" class="field">
              <label class="body" for="show-name">Title</label>
              <input class="body" id="show-name" name="title" required maxlength="60" value="${esc(show.name)}">
              <button type="submit" class="body button">Save title</button>
              <p class="body meta" role="status"></p>
            </form>
          </details>
          <button class="body link-button" data-act="edit-topics" ${library.topics.canEdit ? '' : 'disabled'}>${esc(topicEditLabel(library.topics))}</button>
          <p class="body topic-status" role="status"></p>
        </section>` : ''}
        <section class="routine-card">
          <h2 class="heading">${subscription.gift ? 'Gift ends' : subscription.cancelAt ? 'Subscription ends' : ''}</h2>
          <p class="body">${esc(subscription.cancelAt)}</p>
          <div class="subscription-actions">
            ${subscription.gift ? '<button class="body link-button" data-act="gift-subscribe">Extend your coaching</button>' : ''}
            ${subscription.gift ? '' : subscription.cancelAt
              ? '<a class="body link-button" href="/subscription/confirmation">View cancellation</a>'
              : '<button class="body link-button" data-act="cancel-subscription">Cancel subscription</button>'}
            <a class="body link-button" href="/terms">Refund policy</a>
            <button class="body link-button" data-act="privacy">Privacy and data</button>
          </div>
        </section>
      </aside>
    </div>
    <div class="body live-error" role="alert"></div>
  </main>`;
}
