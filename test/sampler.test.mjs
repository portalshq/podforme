import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { SAMPLE_SHOWS } from '../public/sample-shows.js';
import { resolveSwitcher, sampleSwitcher, switcherEpisode, switcherPreview, SWITCHER_GOALS, SWITCHER_STYLES } from '../public/episodes.js';

test('sampler has three fixed show identities and four distinct styles per goal', () => {
  assert.deepEqual(SWITCHER_GOALS.map(g => g.id), ['decide', 'learn', 'ahead']);
  assert.equal(SWITCHER_STYLES.length, 4);
  for (const [goal, show] of Object.entries(SAMPLE_SHOWS)) {
    const titles = new Set();
    const audio = new Set();
    for (const { id: style, label } of SWITCHER_STYLES) {
      const { item, episode } = resolveSwitcher(goal, style);
      assert.equal(item.showName, show.name);
      assert.equal(item.cover, show.cover);
      assert.deepEqual(item.topics, show.tags);
      assert.equal(item.duration, 10);
      assert.ok(item.script.length > 300);
      const markup = switcherEpisode(goal, style);
      assert.equal((markup.match(/<audio /g) || []).length, 1);
      assert.equal((markup.match(/data-act="sample-episode"/g) || []).length, 1);
      assert.ok(!markup.includes('Episode previews'));
      assert.ok(switcherPreview(goal, style).includes(show.name));
      assert.ok(existsSync('public' + episode.audio));
      assert.ok(statSync('public' + episode.audio).size > 10000);
      titles.add(episode.title);
      audio.add(episode.audio);
    }
    assert.equal(titles.size, 4);
    assert.equal(audio.size, 4);
  }
});

test('sampler defaults to a supported goal and style', () => {
  const { goal, style } = resolveSwitcher('career', 'missing');
  assert.equal(goal, 'decide');
  assert.equal(style, 'clear');
  assert.match(sampleSwitcher(goal, style), /data-switcher-preview data-goal="decide"/);
});
