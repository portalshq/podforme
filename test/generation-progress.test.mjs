import test from 'node:test';
import assert from 'node:assert/strict';
import { GENERATION_STAGES, generationEstimate, etaLabel } from '../public/generation-progress.js';

test('generation advances through stages without reaching completion before the recording is ready', () => {
  let previous = 90;
  for (const stage of GENERATION_STAGES) {
    for (const elapsed of [0, 5, 15, 60, 600]) {
      const estimate = generationEstimate(stage.id, 1000, 1000 + elapsed * 1000);
      assert.ok(estimate.percent >= stage.start && estimate.percent <= stage.end);
      assert.ok(estimate.percent < 100);
      assert.ok(estimate.remaining >= 15);
    }
    const { percent } = generationEstimate(stage.id, 1000, 1000);
    assert.ok(percent >= previous);
    previous = percent;
  }
  assert.equal(etaLabel(generationEstimate('enhance', 1000, 1000).remaining), 'About 3 minutes remaining');
  assert.equal(etaLabel(15), 'About 30 seconds remaining');
});
