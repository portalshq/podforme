// Narration has a total duration but no word timestamps. Estimate sentence
// positions by spoken text length, and keep the reader free to scroll or select.
function renderTranscript(container, text) {
  const sentences = text.match(/[^.!?\n]+[.!?]*|[.!?]+/g) || [text];
  const cues = [];
  let offset = 0;
  let paragraph;
  for (const sentence of sentences) {
    const line = sentence.trim();
    if (!line) continue;
    if (!paragraph || paragraph.textContent.length > 240) {
      paragraph = document.createElement('p');
      container.append(paragraph);
    }
    const span = document.createElement('span');
    span.textContent = line;
    if (paragraph.firstChild) paragraph.append(' ');
    paragraph.append(span);
    cues.push({ span, offset });
    offset += line.length;
  }
  return { cues, length: offset };
}

export function openTranscript(toggle, api) {
  const player = toggle.closest('.player');
  const audio = player.querySelector('audio');
  const dialog = player.querySelector('dialog');
  const scroll = dialog.querySelector('.transcript-scroll');
  const text = dialog.querySelector('.transcript-text');
  const play = dialog.querySelector('[data-transcript-play]');
  const follow = dialog.querySelector('[data-follow]');
  const controller = new AbortController();
  const { signal } = controller;
  let transcript;
  let current;
  let following = true;

  function updatePlayback() {
    play.textContent = audio.paused ? 'Play' : 'Pause';
    if (!transcript || !audio.duration || !Number.isFinite(audio.duration)) return;
    const position = audio.currentTime / audio.duration * transcript.length;
    const cue = transcript.cues.findLast(item => item.offset <= position)?.span;
    if (!cue) return;
    if (cue !== current) {
      current?.removeAttribute('aria-current');
      current = cue;
      current.setAttribute('aria-current', 'true');
    }
    if (!following || audio.paused || !window.getSelection()?.isCollapsed) return;
    const bounds = scroll.getBoundingClientRect();
    const line = current.getBoundingClientRect();
    if (line.bottom > bounds.bottom - 24 || line.top < bounds.top)
      scroll.scrollTop += line.top - bounds.top - scroll.clientHeight * 0.25;
  }

  function pauseFollowing() {
    following = false;
    follow.hidden = false;
  }

  for (const event of ['pointerdown', 'wheel', 'touchstart', 'keydown'])
    scroll.addEventListener(event, pauseFollowing, { signal, passive: true });
  for (const event of ['timeupdate', 'play', 'pause', 'seeked', 'loadedmetadata'])
    audio.addEventListener(event, updatePlayback, { signal });
  follow.addEventListener('click', () => {
    following = true;
    follow.hidden = true;
    window.getSelection()?.removeAllRanges();
    updatePlayback();
  }, { signal });
  play.addEventListener('click', () => {
    if (audio.paused) audio.play().catch(() => { play.textContent = 'Retry'; });
    else audio.pause();
  }, { signal });
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close(), { signal });
  dialog.addEventListener('close', () => {
    controller.abort();
    toggle.setAttribute('aria-expanded', 'false');
    follow.hidden = true;
  }, { once: true });
  dialog.showModal();
  toggle.setAttribute('aria-expanded', 'true');
  scroll.scrollTop = 0;
  updatePlayback();
  const path = audio.getAttribute('src').replace('/api/audio/', '/api/transcript/');
  api(path, undefined, signal).then(result => {
    if (signal.aborted) return;
    text.replaceChildren();
    text.removeAttribute('role');
    transcript = renderTranscript(text, result.transcript);
    updatePlayback();
  }).catch(() => {
    if (!signal.aborted) text.textContent = 'The transcript is unavailable. Close and try again.';
  });
}
