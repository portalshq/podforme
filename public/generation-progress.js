// Estimates are intentionally approximate. Only a saved, ready recording reaches 100%.
export const GENERATION_STAGES = [
  { id: 'enhance', label: 'Planning your coaching show', seconds: 15, start: 90, end: 92 },
  { id: 'research', label: 'Researching your topics', seconds: 45, start: 92, end: 95 },
  { id: 'write', label: 'Writing your sessions', seconds: 35, start: 95, end: 98 },
  { id: 'narration', label: 'Recording your preview', seconds: 40, start: 98, end: 99 },
  { id: 'persist', label: 'Finishing your first session', seconds: 5, start: 99, end: 99 },
];

export function generationEstimate(stage, started, time = Date.now()) {
  const index = Math.max(0, GENERATION_STAGES.findIndex(item => item.id === stage));
  const current = GENERATION_STAGES[index];
  const elapsed = Math.max(0, (time - started) / 1000 || 0);
  const fraction = Math.min(0.95, elapsed / current.seconds);
  const percent = Math.floor(current.start + (current.end - current.start) * fraction);
  const remaining = Math.max(15, current.seconds - elapsed) +
    GENERATION_STAGES.slice(index + 1).reduce((sum, item) => sum + item.seconds, 0);
  return { index, percent, remaining: Math.ceil(remaining) };
}

export function etaLabel(seconds) {
  if (seconds <= 30) return 'About 30 seconds remaining';
  if (seconds <= 60) return 'About 1 minute remaining';
  return 'About ' + Math.ceil(seconds / 60) + ' minutes remaining';
}
