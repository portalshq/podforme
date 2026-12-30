import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { TASTE_COVERS, rotatedCovers } from '../src/taste-covers.mjs';
import { fallbackTasteConcepts } from '../src/editorial.mjs';

test('rotations use distinct available artwork and change between seeds', () => {
  assert.equal(new Set(TASTE_COVERS).size, TASTE_COVERS.length);
  for (const cover of TASTE_COVERS) {
    assert.ok(existsSync(new URL(`../public/media/cover-batches/google-8374487350121594880/${cover}.webp`, import.meta.url)), cover);
  }
  const first = rotatedCovers(4, '12345678');
  const second = rotatedCovers(4, '87654321');
  assert.equal(new Set(first).size, 4);
  assert.equal(new Set(second).size, 4);
  assert.notDeepEqual(first, second);
});

test('fallback cards can be reconstructed from their rotation seed', () => {
  const topics = ['sales'];
  const cards = fallbackTasteConcepts(topics, 2, '12345678');
  assert.deepEqual(cards, fallbackTasteConcepts(topics, 2, '12345678'));
  assert.notDeepEqual(cards.map(card => card.cover), fallbackTasteConcepts(topics, 2, '87654321').map(card => card.cover));
  assert.equal(fallbackTasteConcepts(topics, 2, 'legacy')[0].id, 'fallback-2-0');
});

test('fallback cards use distinct Google cover images, including legacy cards', () => {
  for (const seed of ['12345678', '87654321', 'legacy']) {
    const cards = fallbackTasteConcepts(['marketing'], 2, seed);
    assert.equal(new Set(cards.map(card => card.cover)).size, cards.length);
    for (const { cover } of cards) {
      assert.ok(TASTE_COVERS.includes(cover), cover);
      assert.ok(existsSync(new URL(`../public/media/cover-batches/google-8374487350121594880/${cover}.webp`, import.meta.url)), cover);
    }
  }
});
