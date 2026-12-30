import { coverSeed, rotatedCovers } from './taste-covers.mjs';

export const FUNNEL_STEPS = [
  'motivation',
  'topics',
  'outcome',
  'taste',
  'schedule',
  'focusPrompt',
  'tasteTest',
  'email',
  'generate',
  'checkout',
  'activation',
];

export const PROGRESS_STEPS = FUNNEL_STEPS.filter(step => step !== 'generate' && step !== 'activation');

export const PROMPT_MIN_LENGTH = 25;
export const PROMPT_MAX_LENGTH = 400;
export const TASTE_TEST_SIZE = 4;
export const TASTE_SELECTION_LIMIT = 3;

const LEGACY_GOAL_MAP = {
  explore: 'habits',
  commute: 'inspire',
};

export const GOAL_ALIASES = {
  ahead: 'ahead',
  informed: 'ahead',
  news: 'ahead',
  edge: 'ahead',
  career: 'career',
  work: 'career',
  professional: 'career',
  growth: 'career',
  learn: 'learn',
  skill: 'learn',
  skills: 'learn',
  master: 'learn',
  mastery: 'learn',
  habits: 'habits',
  habit: 'habits',
  explore: 'habits',
  curious: 'habits',
  decide: 'decide',
  decision: 'decide',
  decisions: 'decide',
  models: 'decide',
  commute: 'inspire',
  practice: 'inspire',
  inspire: 'inspire',
  entertain: 'inspire',
  stories: 'inspire',
};

export function resolveGoalParam(value) {
  if (typeof value !== 'string') return '';
  return GOAL_ALIASES[value.trim().toLowerCase()] || '';
}

const topic = (id, label, category, description, angle, followUp) => ({
  id, label, category, description, angle, followUp,
});

export const TOPICS = [
  topic('artificial-intelligence', 'Artificial intelligence', 'Technology', 'Models, agents and the systems changing work', 'What makes an AI capability genuinely useful?', 'Why a confident AI answer can still be wrong'),
  topic('machine-learning', 'Machine learning', 'Technology', 'How machines learn from data and feedback', 'What actually improves a model?', 'How a model can pass the test and fail in the real world'),
  topic('robotics', 'Robotics', 'Technology', 'Machines that perceive, move and act', 'Why physical intelligence is a different challenge', 'Why picking up a towel is so hard for a robot'),
  topic('future-of-work', 'Future of work', 'Technology', 'Skills, organizations and new ways to work', 'Which skills compound as tools change?', 'What the four-day week changes about a meeting'),
  topic('software-engineering', 'Software engineering', 'Technology', 'Architecture, systems and the craft of building', 'How to build systems that survive success', 'How a tiny change can take a whole service offline'),
  topic('cybersecurity', 'Cybersecurity', 'Technology', 'Security, privacy and resilient systems', 'Security as a design constraint', 'Why a familiar sender can fool a busy team'),
  topic('data-science', 'Data science', 'Technology', 'Evidence, analysis and better questions', 'The question behind the dashboard', 'How an average can hide two opposite trends'),
  topic('product-design', 'Product design', 'Business', 'Interfaces, systems and customer behavior', 'Why useful products feel obvious', 'What a door handle can teach us about an app'),
  topic('entrepreneurship', 'Entrepreneurship', 'Business', 'Ideas, customers and building under uncertainty', 'What turns an idea into a business?', 'What your first paying customer can tell you'),
  topic('startups', 'Startups', 'Business', 'Finding a wedge and building distribution', 'The discipline of choosing a wedge', 'How a founder finds the first ten customers'),
  topic('venture-capital', 'Venture capital', 'Business', 'Capital, markets and company formation', 'What investors are actually underwriting', 'Why two investors can value the same startup differently'),
  topic('marketing', 'Marketing', 'Business', 'Positioning, creative and demand', 'The shortest path to a clear offer', 'What makes an ad memorable after the brand name fades'),
  topic('sales', 'Sales', 'Business', 'Conversations, offers and commercial execution', 'How to find the real buying constraint', 'The question that uncovers who can say yes'),
  topic('leadership', 'Leadership', 'Business', 'Teams, decisions and responsibility', 'How leaders create clarity', 'Why the last person to speak can change a meeting'),
  topic('management', 'Management', 'Business', 'Operating systems for teams', 'The operating rhythm behind progress', 'When a weekly update becomes a bottleneck'),
  topic('negotiation', 'Negotiation', 'Business', 'Trade-offs, incentives and agreements', 'A better way to prepare for a negotiation', 'What happens when both sides want different things'),
  topic('personal-finance', 'Personal finance', 'Finance', 'Money decisions and long-term options', 'The financial habit that creates options', 'Why an irregular paycheck changes a household budget'),
  topic('investing', 'Investing', 'Finance', 'Markets, risk and compounding', 'The difference between a thesis and a bet', 'What a falling share price can hide about a business'),
  topic('economics', 'Economics', 'Finance', 'Incentives, institutions and growth', 'An indicator is not an explanation', 'Why a busy restaurant might leave tables empty'),
  topic('markets', 'Markets', 'Finance', 'Prices, competition and industry structure', 'How markets reveal what people value', 'How an auction reveals what buyers are willing to pay'),
  topic('real-estate', 'Real estate', 'Finance', 'Cities, housing and property markets', 'The system behind a property decision', 'What a new train station can change about a neighborhood'),
  topic('science', 'Science', 'Science', 'Evidence and the frontier of knowledge', 'How to think like a scientist', 'What a failed experiment can reveal'),
  topic('physics', 'Physics', 'Science', 'Matter, energy and the structure of reality', 'The surprising usefulness of abstraction', 'Why a spinning skater speeds up by pulling in her arms'),
  topic('biology', 'Biology', 'Science', 'Life, evolution and living systems', 'Why living systems are hard to reduce', 'How an octopus changes color in a fraction of a second'),
  topic('medicine', 'Medicine', 'Science', 'Health science and clinical discovery', 'Evidence before certainty', 'Why two trials can reach different conclusions'),
  topic('space', 'Space exploration', 'Science', 'The universe and our next horizons', 'What space exploration teaches about systems', 'How a spacecraft borrows speed from a planet'),
  topic('climate', 'Climate and environment', 'Science', 'Earth systems and the future we are shaping', 'See an environment as a system', 'Why two blocks in the same city can feel worlds apart'),
  topic('psychology', 'Psychology', 'Science', 'Mind, behavior and decision-making', 'Why knowing is not the same as doing', 'How the order of two questions changes an answer'),
  topic('history', 'History', 'Humanities', 'The past behind today’s big questions', 'Read the past without assuming the ending', 'What a grocery receipt can tell us about a hundred years ago'),
  topic('philosophy', 'Philosophy', 'Humanities', 'Questions about meaning, truth and action', 'The question underneath the question', 'Can a promise bind you to an impossible task?'),
  topic('politics', 'Politics and institutions', 'Society', 'Power, policy and public choices', 'How institutions shape outcomes', 'How a single committee can change a bill'),
  topic('geopolitics', 'Geopolitics', 'Society', 'Power and relationships among states', 'Look beyond the headline', 'Why a narrow strait can shape a global trade route'),
  topic('sociology', 'Sociology', 'Society', 'Groups, institutions and social change', 'The patterns inside individual stories', 'How an unwritten rule spreads through a group'),
  topic('education', 'Education', 'Learning', 'Learning science and better teaching', 'Design a learning loop you can repeat', 'What a wrong answer can teach a teacher'),
  topic('language', 'Languages', 'Learning', 'Communication across languages and cultures', 'Why a language becomes usable', 'Why some languages give you several ways to say you'),
  topic('writing', 'Writing', 'Learning', 'Clarity, argument and expression', 'Writing is thinking made inspectable', 'How changing the first sentence changes the whole story'),
  topic('public-speaking', 'Public speaking', 'Learning', 'Presenting ideas with confidence', 'The goal is not performance; it is connection', 'What a pause can do for an argument'),
  topic('design', 'Design and aesthetics', 'Culture', 'Visual thinking and the built world', 'How taste becomes a design decision', 'Why a font can make a street sign easier to read'),
  topic('art', 'Art and art thinking', 'Culture', 'Works, movements and ways of seeing', 'Look before you interpret', 'What a painting reveals when you look at its edges'),
  topic('film', 'Film and filmmaking', 'Culture', 'Story, image and moving worlds', 'Why a scene stays with you', 'How an editor changes a scene without changing the dialogue'),
  topic('music', 'Music and sound', 'Culture', 'Listening, composition and performance', 'Listen for structure, not only mood', 'Why a rest can change the rhythm of a whole phrase'),
  topic('books', 'Books and literature', 'Culture', 'Stories, language and the human record', 'What a book lets you notice', 'What a narrator leaves out of a story'),
  topic('interactive-entertainment', 'Games and interactive entertainment', 'Culture', 'Play, systems and participatory stories', 'Why interactive worlds hold attention', 'How a game teaches you its rules without a tutorial'),
  topic('media', 'Media and storytelling', 'Culture', 'How attention and narrative shape belief', 'The format is part of the message', 'How two headlines can tell different stories about the same event'),
  topic('photography', 'Photography', 'Culture', 'Seeing, framing and documenting reality', 'The decision inside a frame', 'What changes when the photographer takes one step back'),
  topic('architecture', 'Architecture and cities', 'Culture', 'Buildings, places and urban systems', 'A city teaches through its layout', 'Why some town squares invite people to stay'),
  topic('travel', 'Travel and place', 'Lifestyle', 'Curiosity about places and people', 'Travel as a way of paying attention', 'What a train station reveals about a city'),
  topic('health', 'Health and wellbeing', 'Lifestyle', 'Habits, energy and a sustainable life', 'Make a healthy habit easier to repeat', 'How daily routines change when the clocks move forward'),
  topic('fitness', 'Fitness and movement', 'Lifestyle', 'Strength, mobility and physical practice', 'Progress is a feedback system', 'How a swimmer learns to move with less effort'),
  topic('food', 'Food and cooking', 'Lifestyle', 'Flavor, culture and practical craft', 'Cooking is a system of transformations', 'Why bread develops a crust while the middle stays soft'),
  topic('nature', 'Nature and ecology', 'Lifestyle', 'Living systems and the outdoors', 'Notice the relationships around you', 'How a beaver dam changes a stream'),
  topic('sports', 'Sports and performance', 'Lifestyle', 'Competition, strategy and practice', 'What elite performance makes visible', 'Why the best move can be a pass instead of a shot'),
  topic('relationships', 'Relationships and communication', 'Lifestyle', 'Trust, conflict and connection', 'The skill underneath better conversations', 'How one question can turn an argument into a conversation'),
  topic('creativity', 'Creativity', 'Learning', 'Ideas, constraints and making', 'Creativity needs a practice, not a mood', 'Why a blank page can be harder than a tight brief'),
  topic('career', 'Career growth', 'Business', 'Skills, leverage and professional direction', 'Build a year that compounds', 'How a side project can reveal a new direction'),
  topic('learning-how-to-learn', 'Learning how to learn', 'Learning', 'Memory, practice and mastery', 'Mastery is a feedback loop', 'Why recalling an idea feels harder than rereading it'),
  topic('critical-thinking', 'Critical thinking', 'Learning', 'Reasoning, evidence and judgment', 'The habit that protects good decisions', 'How to spot a missing comparison in a headline'),
  topic('energy', 'Energy and infrastructure', 'World', 'The systems powering modern life', 'Follow the system behind the headline', 'Why the electricity grid needs supply and demand to match'),
  topic('manufacturing', 'Manufacturing and industry', 'World', 'How physical things get made', 'The intelligence inside a factory', 'How one slow machine can set the pace of an entire factory'),
  topic('law', 'Law and public policy', 'Society', 'Rules, rights and institutions', 'How rules become real-world outcomes', 'Why a single word can change how a court reads a rule'),
  topic('religion', 'Religion and belief', 'Humanities', 'Meaning, tradition and institutions', 'How belief shapes a world', 'How different traditions mark the beginning of a new year'),
  topic('future-of-civilization', 'The future of civilization', 'World', 'Institutions, technology and long horizons', 'What kind of future are we building?', 'What ancient cities can teach us about planning for centuries'),
];

const aiWorkIdeas = [
  ['Case study', 'The AI recap that missed one client promise',
    'Trace how a team lead catches a subtle omission in an automated summary before it costs an account.'],
  ['Mental model', 'Why confident AI answers still fail edge cases',
    'Learn a three-check verification habit for spotting plausible errors in high-stakes work.'],
  ['Stress-test', 'Who trains juniors when AI drafts first?',
    'Weigh two operating models for building real judgment when entry-level tasks get automated.'],
  ['Daily drill', 'Convert one recurring meeting into a 5-minute brief',
    'Run a two-minute audit on today’s calendar to replace status syncs with sharper decisions.'],
];

export function fallbackTasteConcepts(topicIds, revision, seed = coverSeed()) {
  const topics = topicIds.map(id => TOPICS.find(topic => topic.id === id));
  const [first, second = first, third = first] = topics;
  const aiWork = topics.length === 2 && topicIds.includes('artificial-intelligence') && topicIds.includes('future-of-work');
  const ideas = aiWork ? aiWorkIdeas : [
    ['Case study', first.followUp, `Examine the decision point behind a real shift in ${first.label.toLowerCase()}.`],
    ['Mental model', second.angle, `Apply a core framework from ${second.description.toLowerCase()} to a real trade-off.`],
    ['Stress-test', `The costly blind spot in ${third.label.toLowerCase()}`,
      'Compare two competing explanations and the evidence that separates signal from consensus.'],
    ['Daily drill', `A 5-minute field test for ${first.label.toLowerCase()}`,
      `Turn one core principle from ${first.label.toLowerCase()} into a concrete experiment for today.`],
  ];
  // Keep old saved fallback IDs readable while new cards carry their rotation seed.
  const covers = seed === 'legacy' ? ['staircase', 'aperture', 'chess', 'metronome'] : rotatedCovers(ideas.length, seed);
  return ideas.map(([format, title, description], index) => ({
    id: seed === 'legacy' ? `fallback-${revision}-${index}` : `fallback-${revision}-${seed}-${index}`,
    format, title, description, cover: covers[index],
  }));
}

export const GOALS = [
  { id: 'ahead', label: 'Get a daily edge in your field', short: 'Get a daily edge in your field', desc: 'Spot shifts early and turn noise into useable knowledge' },
  { id: 'learn', label: 'Master a new skill in 10 minutes a day', short: 'Master a new skill', desc: 'Build through daily practice' },
  { id: 'decide', label: 'Sharpen your decision-making', short: 'Sharpen your decision-making', desc: 'Stress-test hard choices with proven frameworks' },
  { id: 'career', label: 'Accelerate your career growth', short: 'Accelerate your career growth', desc: 'Develop leadership and negotiation skills' },
  { id: 'habits', label: 'Build habits that stick', short: 'Build habits that stick', desc: 'Turn daily intention into repeatable results' },
  // { id: 'commute', label: 'Turn downtime into deliberate practice', desc: 'Convert walks and drives into structured skill reps' },
  { id: 'inspire', label: 'Be entertained and inspired', short: 'Be inspired', desc: 'Find surprising stories' }
];

export const FRUSTRATIONS = [
  { id: 'too-much', label: 'Information overload', desc: "I'm unsure what to focus on" },
  { id: 'not-enough-time', label: 'Zero study time', desc: 'No blocks left for deep reading' },
  { id: 'repetitive', label: 'Content feels repetitive', desc: 'Hearing the same recycled takes' },
  { id: 'discovery', label: 'Good material is hard to find', desc: 'Too much searching for real rigor' },
  { id: 'shallow', label: 'Surface-level advice', desc: 'Missing nuance when stakes rise' },
  { id: 'inconsistent', label: 'I lose momentum', desc: 'Hard to sustain daily practice' },
  { id: 'prioritize', label: 'Where do I start?', desc: 'I need a clear learning plan' },
  { id: 'application', label: 'Knowing vs. applying', desc: 'Trouble turning ideas into results' },
];

export const DEPTHS = [
  { id: 'brief', label: '5-minute drill', desc: 'Core mental model and same-day action' },
  { id: 'balanced', label: 'Balanced explanation', desc: 'The idea, context and implications' },
  { id: 'deep', label: 'Deep exploration', desc: 'Connections, nuance and the details' },
];

export const STYLES = [
  { id: 'clear', label: 'Clear and concise', desc: 'Get to the point without filler' },
  { id: 'story', label: 'Case-driven', desc: 'Anchor lessons in real history' },
  { id: 'analytical', label: 'Analytical', desc: 'Compare evidence and trade-offs' },
  { id: 'conversational', label: 'Conversational', desc: 'Make hard problems feel approachable' },
];

export const PRACTICALITY = [
  { id: 'action', label: 'Action-first (Recommended)', desc: 'End every session with a concrete drill or prompt' },
  { id: 'balanced', label: 'A balanced mix', desc: 'Explain the framework, then show where to apply it' },
  { id: 'ideas', label: 'Strategic perspective', desc: 'Sharpen judgment and long-horizon thinking first' },
];

export const ROUTINES = [
  { id: 'morning', label: 'Morning', desc: 'Start my day informed', time: '07:00' },
  { id: 'commute', label: 'On the go', desc: 'Make the most of a walk or commute', time: '08:00' },
  { id: 'break', label: 'Midday', desc: 'A worthwhile break', time: '12:00' },
  { id: 'evening', label: 'Evening', desc: 'Wind down with something to reflect on', time: '18:00' },
];

export const DURATIONS = [5, 10, 15, 20];

export const DEFAULT_PROFILE = {
  goal:'', topics:[], frustrations:[], depth:'balanced', style:'clear', practical:'action',
  duration:null, routine:'', time:'', timezone:'UTC', concepts:[],
  listenerName:'', focusPrompt:'', email:'', alertPhone:'', alertChannel:'sms'
};

const topicIds = new Set(TOPICS.map(t => t.id));
export const INITIAL_TOPIC_LIMIT = 3;
export const LIBRARY_TOPIC_LIMIT = INITIAL_TOPIC_LIMIT;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_PATTERN = /^[+\d][\d\s().-]{6,24}$/;

export function isValidEmail(value) {
  return typeof value === 'string' && value.trim().length <= 254 && EMAIL_PATTERN.test(value.trim());
}

export function isValidPhone(value) {
  return typeof value === 'string' && PHONE_PATTERN.test(value.trim()) && value.replace(/\D/g, '').length >= 7;
}

export function normalizeTimeZone(zone, fallback = 'UTC') {
  if (typeof zone !== 'string' || !zone || zone.length > 60) return fallback;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return zone;
  } catch {
    return fallback;
  }
}

export function deviceTimeZone(saved) {
  const fallback = normalizeTimeZone(saved);
  try {
    return normalizeTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone, fallback);
  } catch {
    return fallback;
  }
}

const listValid = (value, max, valid, message) => {
  if (!Array.isArray(value) || value.length > max || new Set(value).size !== value.length || value.some(x => !valid.has(x))) throw Error(message);
};

export function validateTopics(topics, limit = INITIAL_TOPIC_LIMIT) {
  listValid(topics, limit, topicIds, `Choose up to ${limit} topics.`);
  if (!topics.length) throw Error('Choose at least one topic.');
  return topics;
}

export function tasteInputs(profile) {
  const { goal, topics, frustrations, depth, style, practical, duration, routine, focusPrompt } = profile;
  return { goal, topics, frustrations, depth, style, practical, duration, routine, focusPrompt };
}

export function validateProfile(p, complete = false, limit = INITIAL_TOPIC_LIMIT, conceptOptions = []) {
  if (!p || typeof p !== 'object') throw Error('Choose your preferences.');
  const rawGoal = typeof p.goal === 'string' ? p.goal.trim() : '';
  const goal = LEGACY_GOAL_MAP[rawGoal] ?? rawGoal;
  if (!new Set(GOALS.map(x => x.id)).has(goal) && goal !== '') throw Error('Choose a valid coaching goal.');
  if (complete || !Array.isArray(p.topics) || p.topics.length) validateTopics(p.topics, limit);
  if (p.custom) throw Error('Choose topics from the list.');
  // Older drafts may contain several choices or the retired unwind option.
  listValid(p.frustrations ?? [], 4, new Set([...FRUSTRATIONS.map(x => x.id), 'unwind']), 'Choose a valid learning challenge.');
  const concepts = p.concepts ?? [];
  const conceptById = new Map(conceptOptions.map(concept => [concept.id, concept]));
  listValid(concepts, TASTE_SELECTION_LIMIT, conceptById, 'Choose up to three of your episode ideas.');
  for (const [key, options] of [['depth', DEPTHS], ['style', STYLES], ['practical', PRACTICALITY], ['routine', ROUTINES]]) {
    if (!options.some(x => x.id === p[key]) && !(key==='routine' && p[key]==='')) throw Error('Invalid ' + key + '.');
  }
  if ((p.duration != null && !DURATIONS.includes(p.duration)) ||
      (p.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time))) throw Error('Invalid listening preferences.');
  const listenerName = typeof p.listenerName === 'string' ? p.listenerName.trim() : '';
  if (listenerName.length > 60) throw Error('Keep your name or show title under 60 characters.');
  const focusPrompt = typeof p.focusPrompt === 'string' ? p.focusPrompt.trim() : '';
  if (focusPrompt.length > PROMPT_MAX_LENGTH) throw Error(`Keep your prompt under ${PROMPT_MAX_LENGTH} characters.`);
  const email = typeof p.email === 'string' ? p.email.trim().toLowerCase() : '';
  if (email && !isValidEmail(email)) throw Error('Enter a valid email address.');
  const alertPhone = typeof p.alertPhone === 'string' ? p.alertPhone.trim() : '';
  if (alertPhone && !isValidPhone(alertPhone)) throw Error('Enter a valid phone number for text or WhatsApp alerts.');
  const alertChannel = p.alertChannel === 'whatsapp' ? 'whatsapp' : 'sms';
  if (complete && (!goal || !p.topics.length || !p.depth || !p.style || !p.practical ||
      !p.duration || !p.routine || !p.time || focusPrompt.length < PROMPT_MIN_LENGTH)) {
    throw Error('Finish your preferences first.');
  }
  return {
    goal,
    topics: p.topics,
    frustrations: (p.frustrations ?? []).filter(id => id !== 'unwind'),
    depth: p.depth,
    style: p.style,
    practical: p.practical,
    duration: p.duration ?? null,
    routine: p.routine,
    time: p.time || '',
    timezone: normalizeTimeZone(p.timezone),
    concepts,
    ...(concepts.length ? { conceptGuide: concepts.map(id => conceptById.get(id)) } : {}),
    listenerName,
    focusPrompt,
    email,
    alertPhone,
    alertChannel,
    ...(alertPhone && p.alertConsent === true ? { alertConsent: true } : {}),
  };
}
