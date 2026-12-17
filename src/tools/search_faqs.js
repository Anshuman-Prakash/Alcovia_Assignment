'use strict';

const { getState } = require('../store');

// Keyword matching with light stemming. Deliberately simple and predictable:
// an entry is returned only if it covers at least half of the meaningful words in the query,
// matches at least one of them in its question, and scores close to the best entry.
// Otherwise: no results, never a "nearest guess".

const STOPWORDS = new Set(
  ('a an the is are am was were be been do does did done i im me my mine we our you your he she him his her ' +
    'it its they them their of to in on for at by with and or but not no what whats when where which who whom ' +
    'how why can could would should will shall may might there this that these those about if so any get got ' +
    'have has had please tell know want need us from as than then just also much many some into out up let ' +
    'there here hi hello thanks thank ok okay one')
    .split(' ')
);

// Words people use that the FAQ text does not, mapped to a word the FAQs do use.
const SYNONYM_WORDS = {
  move: 'reschedule', postpone: 'reschedule', shift: 'reschedule', rebook: 'reschedule',
  holiday: 'break', holidays: 'break', vacation: 'break', christmas: 'break',
  money: 'refund', cost: 'fee', price: 'fee', pay: 'payment', paid: 'payment', instalment: 'payment',
  duration: 'long', minutes: 'long',
  brother: 'sibling', sister: 'sibling',
  privacy: 'protected', safe: 'protected',
};

const MIN_SHARE_OF_BEST = 0.6;
const MAX_RESULTS = 5;

function stem(word) {
  let w = word;
  if (w.length > 4 && w.endsWith('ies')) w = w.slice(0, -3) + 'y';
  else if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith('es')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  if (w.length > 4 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

const SYNONYMS = Object.fromEntries(Object.entries(SYNONYM_WORDS).map(([k, v]) => [stem(k), stem(v)]));

function tokens(text) {
  return text
    .toLowerCase()
    .replace(/'s\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w && !STOPWORDS.has(w))
    .map(stem);
}

function score(queryGroups, faq) {
  const inQuestion = new Set(tokens(faq.question));
  const inAnswer = new Set([...tokens(faq.answer), ...tokens(faq.category)]);
  let points = 0;
  let matched = 0;
  let questionHits = 0;
  for (const group of queryGroups) {
    if (group.some((t) => inQuestion.has(t))) {
      points += 2;
      matched += 1;
      questionHits += 1;
    } else if (group.some((t) => inAnswer.has(t))) {
      points += 1;
      matched += 1;
    }
  }
  const relevant = questionHits > 0 && matched / queryGroups.length >= 0.5;
  // Tie-break: among equal matches, prefer the more focused question (fewer words the query did not ask about).
  // 0.05 per word can never outweigh a real match (worth 1 or 2 points).
  return relevant ? points - 0.05 * inQuestion.size : 0;
}

module.exports = {
  name: 'search_faqs',
  description:
    'Search the programme FAQs (policies such as rescheduling rules, refunds, winter break, session length, ' +
    'payments, support hours). Pass the user\'s question in plain words. Results are ordered best match first; ' +
    'answer from the first result and quote its policy faithfully. Only the current version of each policy is ' +
    'returned, so do not rely on older policy text from memory. An empty result list means the FAQs do not ' +
    'cover the question: say you do not know and suggest asking the coach, do not guess an answer. ' +
    'Use this for general programme questions, not for facts about a specific student.',
  input_schema: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        maxLength: 300,
        description: 'The question in natural language, e.g. "how much notice do I need to reschedule?"',
      },
    },
    required: ['query'],
    additionalProperties: false,
  },
  handler({ caller }, args) {
    const queryGroups = [...new Set(tokens(args.query))].map((t) => (SYNONYMS[t] ? [t, SYNONYMS[t]] : [t]));
    if (queryGroups.length === 0) return { results: [] };
    const scored = getState()
      .faqs.filter((f) => !f.superseded)
      .filter((f) => f.audience === 'all' || (f.audience === 'internal' && caller.role === 'coach'))
      .map((f) => ({ f, points: score(queryGroups, f) }))
      .filter((x) => x.points > 0)
      .sort((a, b) => b.points - a.points || b.f.updated_at.localeCompare(a.f.updated_at));
    const best = scored.length ? scored[0].points : 0;
    const results = scored
      .filter((x) => x.points >= best * MIN_SHARE_OF_BEST)
      .slice(0, MAX_RESULTS)
      .map(({ f }) => ({ faq_id: f.faq_id, question: f.question, answer: f.answer, updated_at: f.updated_at }));
    return { results };
  },
};
