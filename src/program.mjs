import { z } from 'zod';
import { sourceDestination } from './source-urls.mjs';
import { execFile } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { googleCloudTokenProvider } from './google-cloud.mjs';
import { serviceFetch } from './service-response.mjs';
import {
  enhanceAssignment,
  enhanceInstructions,
  researchInstructions,
  programInstructions,
  tasteInstructions,
} from './instructions.mjs';
import {
  DEPTHS,
  FRUSTRATIONS,
  GOALS,
  PRACTICALITY,
  ROUTINES,
  STYLES,
  TASTE_TEST_SIZE,
  TOPICS,
} from './editorial.mjs';

const covers = [
  'prism',
  'orbit',
  'eclipse',
  'silk',
  'ripples',
  'ridge',
  'facade',
  'clockwork',
  'sphere',
  'rail',
  'book',
  'fold',
  'observatory',
  'crystal',
  'poppy',
  'wave',
  'circuit',
  'harbor',
  'chess',
  'metronome',
  'staircase',
  'turbine',
  'satellite',
  'glacier',
  'canvas',
  'soundboard',
  'ginkgo',
  'lantern',
  'kiln',
  'aperture',
  'switchback',
  'arch',
];
const phrase = z.string().trim().min(3).max(110);
const tasteTest = z.object({
  concepts: z.array(z.object({
    format: phrase.max(32),
    title: phrase.max(100),
    description: z.string().trim().min(35).max(240),
    cover: z.enum(covers),
  })).length(TASTE_TEST_SIZE),
});
const episode = z.object({
  title: phrase,
  topics: z.array(phrase).min(1).max(3),
});
const show = z.object({
  name: phrase.max(58),
  description: z.string().trim().min(45).max(240),
  cover: z.enum(covers),
  episodes: z.array(episode).length(5),
  actionPrompt: z.string().trim().min(20).max(240),
  script: z.string().trim().max(1500),
  evidence: z.array(z.number().int().positive()).min(2).max(4),
});
const fullEpisode = z.object({
  title: phrase,
  topics: z.array(phrase).min(1).max(3),
  description: z.string().trim().min(45).max(280),
  actionPrompt: z.string().trim().min(20).max(240),
  script: z.string().trim().max(26000),
  evidence: z.array(z.number().int().positive()).min(2).max(4),
});

function describeTaste(profile) {
  const byId = (list, id) => list.find((item) => item.id === id);
  return {
    goal: byId(GOALS, profile.goal).label,
    interests: profile.topics.map((id) => byId(TOPICS, id).label),
    obstacles: profile.frustrations.map((id) => byId(FRUSTRATIONS, id)?.label).filter(Boolean),
    depth: byId(DEPTHS, profile.depth).label,
    style: byId(STYLES, profile.style).label,
    practical: byId(PRACTICALITY, profile.practical).label,
    focusPrompt: profile.focusPrompt || undefined,
    routine: byId(ROUTINES, profile.routine).label,
    minutes: profile.duration,
  };
}

function describe(profile) {
  return {
    ...describeTaste(profile),
    listenerName: profile.listenerName || undefined,
    examplesTheyChose: (profile.conceptGuide || []).map(({ format, title, description }) => ({
      format, title, description,
    })),
  };
}


const vertex = process.env.EDITORIAL_PROVIDER === 'vertex';
const googleToken = vertex ? googleCloudTokenProvider() : null;

const defaultVertexModel = 'gemini-3.8-flash';

async function tokenWithin(signal) {
  signal.throwIfAborted();
  let onAbort;
  try {
    const aborted = new Promise((_, reject) => {
      onAbort = () => reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
    });
    return await Promise.race([googleToken(), aborted]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

async function vertexResponse(system, input, options, model = process.env.VERTEX_MODEL || defaultVertexModel) {
  const project = process.env.GOOGLE_CLOUD_PROJECT;
  const signal = options.signal ?? AbortSignal.timeout(120000);
  const url = 'https://aiplatform.googleapis.com/v1/projects/' + project +
    '/locations/global/publishers/google/models/' + model + ':generateContent';
  const result = await serviceFetch('google-cloud', 'editorial.' + options.name, url, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + await tokenWithin(signal),
      'x-goog-user-project': project,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(input) }] }],
      ...(options.research ? { tools: [{ googleSearch: {} }] } : {}),
      generationConfig: {
        maxOutputTokens: (options.limit || 2400) + 1500,
        thinkingConfig: model.startsWith('gemini-2.5')
          ? { thinkingBudget: 1024 }
          : { thinkingLevel: 'LOW' },
        ...(options.schema ? {
          responseMimeType: 'application/json',
          responseJsonSchema: z.toJSONSchema(options.schema, { target: 'draft-7' }),
        } : {}),
      },
    }),
    signal,
  });
  if (result.status === 404 && model !== defaultVertexModel)
    return vertexResponse(system, input, options, defaultVertexModel);
  if (!result.ok) throw Object.assign(Error('Vertex editorial request failed.'), { status: result.status });
  const candidate = (await result.json()).candidates?.[0];
  const text = candidate?.content?.parts?.filter(part => !part.thought).map(part => part.text).join('');
  if (candidate?.finishReason !== 'STOP' || !text) throw Error('The editorial pass was incomplete.');
  if (!options.research) return options.schema ? options.schema.parse(JSON.parse(text)) : text;
  const sources = new Map();
  const destinations = await Promise.all((candidate.groundingMetadata?.groundingChunks || []).map(
    async ({ web }) => web?.uri ? sourceDestination(web.uri) : null,
  ));
  for (const url of destinations) {
    if (url) sources.set(url, { url });
  }
  if (sources.size < 2) throw Error('The research needs more independent sources.');
  return { notes: text, sources: [...sources.values()].map((source, index) => ({ ...source, id: index + 1 })) };
}

async function response(key, name, system, input, options = {}) {
  if (vertex) return vertexResponse(system, input, { ...options, name });
  const request = await serviceFetch('openai', 'editorial.' + name, 'https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || 'gpt-5.4-mini',
      reasoning: { effort: 'low' },
      store: false,
      instructions: system,
      input: JSON.stringify(input),
      max_output_tokens: options.limit || 2400,
      ...(options.research
        ? { tools: [{ type: 'web_search' }], tool_choice: 'required', max_tool_calls: 4 }
        : {}),
      ...(options.schema
        ? {
            text: {
              format: { type: 'json_schema', name, strict: true, schema: z.toJSONSchema(options.schema) },
            },
          }
        : {}),
    }),
    signal: options.signal ?? AbortSignal.timeout(120000),
  });
  if (!request.ok) throw Object.assign(Error('The editorial service is temporarily unavailable.'), { status: request.status });
  const result = await request.json();
  const output = result.output?.filter((item) => item.type === 'message').flatMap((item) => item.content);
  const body = output?.find((item) => item.type === 'output_text');
  if (result.status !== 'completed' || !body?.text) throw Error('The editorial pass was incomplete.');
  if (options.research) {
    const sources = new Map();
    for (const citation of body.annotations || []) {
      if (citation.type !== 'url_citation' || !citation.url?.startsWith('https://')) continue;
      sources.set(citation.url, { url: citation.url, title: citation.title });
    }
    if (
      sources.size < 2 ||
      !result.output.some((item) => item.type === 'web_search_call' && item.status === 'completed')
    ) {
      throw Error('The research needs more independent sources.');
    }
    return {
      notes: body.text,
      sources: [...sources.values()].map((source, index) => ({ ...source, id: index + 1 })),
    };
  }
  return options.schema ? options.schema.parse(JSON.parse(body.text)) : body.text;
}


async function localTasteTest(model, listener, signal) {
  const directory = await mkdtemp(join(tmpdir(), 'podforme-taste-'));
  const input = join(directory, 'listener.json');
  try {
    // Keep the listener's question out of the process arguments.
    await writeFile(input, JSON.stringify(listener), { mode: 0o600 });
    const { stdout } = await promisify(execFile)('llama-completion', [
      '--model', model, '--offline', '--no-display-prompt', '--log-verbosity', '1', '--color', 'off',
      '--conversation', '--single-turn', '--no-escape', '--system-prompt', tasteInstructions, '--file', input,
      '--json-schema', JSON.stringify(z.toJSONSchema(tasteTest)), '--ctx-size', '2048', '--predict', '900',
      '--repeat-penalty', '1.08', '--repeat-last-n', '256', '--temp', '0.7', '--no-warmup',
    ], { signal, killSignal: 'SIGKILL' });
    return tasteTest.parse(JSON.parse(stdout.replace(/\s*\[end of text\]\s*$/, '')));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function checkTasteConcepts(concepts, focusPrompt) {
  const availableCovers = new Set(covers);
  for (const concept of concepts) {
    const sentence = concept.description.match(/^.*?[.!?](?=\s|$)/)?.[0];
    if (!sentence || sentence.length < 35 || /[-:,…]$/.test(concept.title)) return false;
    if (/\b(placeholder|lorem ipsum|your topic here)\b/i.test([concept.title, sentence, concept.format].join(' ')) ||
        /\b(article|website|video|ebook|newsletter)\b/i.test(concept.format) ||
        sentence.match(/\b(1\d{3}|20\d{2})\b/g)?.some(year => !focusPrompt.includes(year)))
      return false;
    concept.description = sentence;
    // Use a different piece of show artwork if the model picked the same image twice.
    if (!availableCovers.has(concept.cover)) concept.cover = [...availableCovers][randomInt(availableCovers.size)];
    availableCovers.delete(concept.cover);
  }
  return ['format', 'title', 'description'].every(field => {
    const values = concepts.map(concept => {
      const words = concept[field].toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      // Catch close variants such as “Explainer” and “Explanation” in a single set.
      return field === 'format' ? words.slice(0, 5) : words;
    });
    return new Set(values).size === TASTE_TEST_SIZE && values.every(Boolean);
  });
}

export async function generateTasteConcepts(profile, signal) {
  const key = process.env.OPENAI_API_KEY;
  const model = process.env.PODFORME_TASTE_MODEL;
  const listener = describeTaste(profile);
  if (vertex ? !process.env.GOOGLE_CLOUD_PROJECT : !key && !model)
    throw Error('The editorial service is temporarily unavailable.');
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted();
    const { concepts } = !vertex && !key
      ? await localTasteTest(model, listener, signal)
      : await response(key, 'taste_test', tasteInstructions, listener, { schema: tasteTest, limit: 900, signal });
    if (checkTasteConcepts(concepts, profile.focusPrompt)) return concepts;
  }
  throw Error('The episode ideas were incomplete.');
}

export async function enhancePrompt(key, planProfile, context) {
  const listener = describe(planProfile);
  const assignment = enhanceAssignment(context);
  const brief = await response(
    key,
    'enhance',
    enhanceInstructions,
    { assignment, listener, context },
  );
  if (brief.length < 240 || brief.length > 5000) throw Error('The editorial brief was incomplete.');
  return { brief, listener };
}

// A preview has a fixed assignment. Build its brief locally so the listener
// can start research without waiting for an additional model request.
export function preparePreviewPlan(profile) {
  const listener = describe(profile);
  const { listenerName, ...researchPreferences } = listener;
  return {
    listener,
    brief: `Create a named daily coaching show with a distinctive premise, five distinct episode ideas and a playable opening to the first episode.
Connect the selected interests to the listener's focus question and chosen formats. Find a concrete example, a counterpoint and a practical payoff. Respect the preferred depth, style and listening time. Seek credible primary sources and independent checks. Avoid invented facts and generic titles.
Preferences: ${JSON.stringify(researchPreferences)}`,
  };
}

export async function researchProgram(key, plan, context) {
  return response(
    key,
    'research',
    researchInstructions,
    { brief: plan.brief, interests: plan.listener.interests, episode: context?.next },
    { research: true, limit: 7200 },
  );
}

export async function writeProgram(key, plan, research, context) {
  const minutes = plan.listener.minutes;
  const words = context ? minutes * 148 : 140;
  const result = await response(
    key,
    'program',
    programInstructions(context, words),
    { brief: plan.brief, listener: plan.listener, context, research },
    { schema: context ? fullEpisode : show, limit: context ? 12000 : 4800 },
  );
  const episodes = context ? [result] : result.episodes;
  const subjects = new Set(episodes.flatMap((ep) => ep.topics));
  if (
    episodes.some((ep) => ep.topics.length > Math.max(2, context?.next?.topics.length || 0)) ||
    [...subjects].some((topic) => !plan.listener.interests.includes(topic)) ||
    (!context && plan.listener.interests.some((topic) => !subjects.has(topic))) ||
    new Set(episodes.map((ep) => ep.title.toLowerCase())).size !== episodes.length ||
    /\b(placeholder|lorem ipsum|your topic here)\b/i.test(
      result.script + episodes.map((ep) => ep.title).join(' '),
    )
  ) {
    throw Error('The program did not match your interests.');
  }
  const wordCount = result.script.split(/\s+/).length;
  const sourceIds = new Set(result.evidence);
  if (
    wordCount < words * 0.76 ||
    wordCount > words * 1.26 ||
    sourceIds.size < 2 ||
    [...sourceIds].some((id) => !research.sources[id - 1])
  )
    throw Error('The episode needs more editorial work.');
  return {
    ...result,
    duration: minutes,
    sources: research.sources.filter((source) => sourceIds.has(source.id)),
  };
}
