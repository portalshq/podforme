import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { SAMPLE_SHOWS } from '../public/sample-shows.js';
import { offerPreview, resolveSwitcher, sampleSwitcher, switcherEpisode, switcherPreview, SWITCHER_GOALS, SWITCHER_STYLES } from '../public/episodes.js';

const coverDirectory = '/media/cover-batches/google-8374487350121594880';

test('sampler has three fixed show identities and four distinct styles per goal', () => {
  assert.deepEqual(SWITCHER_GOALS.map(g => g.id), ['decide', 'learn', 'ahead']);
  assert.equal(SWITCHER_STYLES.length, 4);
  for (const [goal, show] of Object.entries(SAMPLE_SHOWS)) {
    const episodeArt = `${coverDirectory}/${show.episodeCover}.webp`;
    assert.ok(existsSync('public' + episodeArt));
    const titles = new Set();
    const audio = new Set();
    for (const { id: style, label } of SWITCHER_STYLES) {
      const { item, episode } = resolveSwitcher(goal, style);
      assert.equal(item.showName, show.name);
      assert.equal(item.cover, show.cover);
      assert.deepEqual(item.topics, show.tags);
      assert.equal(item.duration, 10);
      assert.ok(item.script.length > 300);
      assert.ok(item.actionPrompt && item.actionPrompt.length > 20);
      const markup = switcherEpisode(goal, style);
      assert.ok(markup.includes(episodeArt));
      assert.ok(offerPreview(item.cover, item).includes(episodeArt));
      assert.equal((markup.match(/<audio /g) || []).length, 1);
      assert.equal((markup.match(/data-act="sample-episode"/g) || []).length, 1);
      assert.ok(!markup.includes('Episode previews'));
      assert.ok(markup.includes('Apply today'));
      const preview = switcherPreview(goal, style);
      assert.ok(preview.includes(`${coverDirectory}/${show.cover}.webp`));
      assert.ok(preview.includes(show.name));
      assert.ok(preview.includes('show-identity'));
      assert.ok(sampleSwitcher(goal, style).includes('Curriculum of One sample switcher'));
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
