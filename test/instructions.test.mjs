import test from 'node:test';
import assert from 'node:assert/strict';
import {
  editorialInstructions, enhanceAssignment, enhanceInstructions, researchInstructions,
  programInstructions, tasteInstructions, narrationInstructions, foundingFormatInstructions,
} from '../src/instructions.mjs';

test('exports the editorial, taste, and narration instructions', () => {
  assert.ok(enhanceInstructions.startsWith(editorialInstructions));
  assert.ok(researchInstructions.startsWith(editorialInstructions));
  assert.match(tasteInstructions, /Return only the requested JSON/);
  assert.match(narrationInstructions, /Speak only the script/);
  assert.match(foundingFormatInstructions, /practical experiment/);
  assert.match(enhanceAssignment(null), /named daily show/);
  assert.match(enhanceAssignment({}), /next full episode/);
});

test('program instructions retain the preview and continuation word counts', () => {
  assert.match(programInstructions(null, 140), /140-word spoken preview/);
  assert.match(programInstructions({}, 740), /approximately 740 words/);
  assert.ok(programInstructions({}, 740).startsWith(editorialInstructions));
});
