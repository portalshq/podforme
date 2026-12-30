// Every entry has a matching image in the cover batch used by artwork().
export const TASTE_COVERS = [
  'aperture', 'arch', 'book', 'canvas', 'chess', 'circuit', 'clockwork', 'crystal',
  'dispatch', 'eclipse', 'facade', 'fold', 'ginkgo', 'glacier', 'harbor', 'kiln',
  'lantern', 'metronome', 'observatory', 'orbit', 'poppy', 'principles', 'prism',
  'rail', 'ridge', 'ripples', 'satellite', 'silk', 'soundboard', 'sphere',
  'staircase', 'station', 'strait', 'switchback', 'timekeepers', 'turbine',
  'typewriter', 'wave',
];

export function coverSeed() {
  return Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0');
}

export function rotatedCovers(count, seed = coverSeed()) {
  const pool = [...TASTE_COVERS];
  let state = parseInt(seed, 16) || 0x9e3779b9;
  for (let i = pool.length - 1; i > 0; i--) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    const j = (state >>> 0) % (i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}
