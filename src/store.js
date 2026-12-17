'use strict';

// Loads the JSON files, cleans them up once, and keeps the result in memory.
// Every data quirk we found is handled here, so tools can trust what they read.
// Successful actions are appended to actions_log.jsonl and replayed on start-up,
// so a restart does not lose a reschedule.

const fs = require('fs');
const path = require('path');
const { parseZonedDateTime, normaliseDataDate } = require('./time');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const ACTIONS_LOG_PATH = process.env.ACTIONS_LOG_PATH || path.join(ROOT, 'actions_log.jsonl');

let state = null;

const normId = (id) => (typeof id === 'string' ? id.trim().toUpperCase() : '');
const cleanText = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');

/** " aarav khanna" -> "Aarav Khanna". Only the first letter of each word is raised, so "D'Souza" stays. */
function displayName(raw) {
  return cleanText(raw)
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/** Key for name matching: lower case, no punctuation ("D'Souza" -> "dsouza"). */
function nameKey(raw) {
  return cleanText(raw).toLowerCase().replace(/[^a-z0-9 ]/g, '');
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
}

function loadStudents() {
  const map = new Map();
  for (const s of readJson('students.json')) {
    const id = normId(s.student_id);
    if (!id || map.has(id)) continue;
    // Phone numbers are deliberately not kept in memory at all.
    map.set(id, {
      student_id: id,
      name: displayName(s.name),
      name_key: nameKey(s.name),
      grade: s.grade,
      coach_id: normId(s.coach_id),
      parent_ids: (s.parent_ids || []).map(normId),
      status: cleanText(s.status).toLowerCase(),
    });
  }
  return map;
}

function loadPeople(file, idField) {
  const map = new Map();
  for (const p of readJson(file)) {
    const id = normId(p[idField]);
    if (!id || map.has(id)) continue;
    // Phones and emails are dropped here so no tool can ever return them.
    map.set(id, { id, name: cleanText(p.name), student_ids: (p.student_ids || []).map(normId) });
  }
  return map;
}

function loadSessions() {
  const map = new Map();
  for (const s of readJson('sessions.json')) {
    const id = normId(s.session_id);
    if (!id || map.has(id)) continue; // S057 appears twice: keep the first copy
    const startMs = parseZonedDateTime(s.start);
    if (startMs === null) continue;
    // internal_note is never loaded: it is staff-only and no tool returns it.
    map.set(id, {
      session_id: id,
      student_id: normId(s.student_id),
      mentor_id: normId(s.mentor_id),
      mentor_name: cleanText(s.mentor_name),
      type: cleanText(s.type),
      start_ms: startMs,
      duration_min: s.duration_min,
      status: cleanText(s.status).toLowerCase(),
      summary_for_family: cleanText(s.summary_for_family) || null,
    });
  }
  return map;
}

function loadProgressLogs() {
  const seen = new Set();
  const out = [];
  for (const l of readJson('progress_logs.json')) {
    const id = normId(l.log_id);
    const date = normaliseDataDate(l.date); // handles DD/MM/YYYY (L006, L023, L042)
    if (!id || seen.has(id) || !date) continue;
    seen.add(id);
    out.push({ log_id: id, student_id: normId(l.student_id), date, text: cleanText(l.text) });
  }
  return out;
}

function loadFaqs() {
  const faqs = readJson('faqs.json').map((f) => ({
    faq_id: normId(f.faq_id),
    question: cleanText(f.question),
    answer: cleanText(f.answer),
    category: cleanText(f.category).toLowerCase(),
    updated_at: normaliseDataDate(f.updated_at),
    audience: cleanText(f.audience).toLowerCase() || 'internal', // unknown audience = treat as internal
  }));
  // Conflicting duplicates (F002/F017, F003/F018): the newest answer to the same question wins.
  const newest = new Map();
  for (const f of faqs) {
    const key = nameKey(f.question);
    const cur = newest.get(key);
    if (!cur || f.updated_at > cur.updated_at) newest.set(key, f);
  }
  return faqs.map((f) => ({ ...f, superseded: newest.get(nameKey(f.question)) !== f }));
}

function loadRoadmaps() {
  const map = new Map();
  for (const r of readJson('roadmaps.json')) {
    const id = normId(r.student_id);
    if (id && !map.has(id)) map.set(id, r);
  }
  return map;
}

function readActionsLog() {
  if (!fs.existsSync(ACTIONS_LOG_PATH)) return [];
  return fs
    .readFileSync(ACTIONS_LOG_PATH, 'utf8')
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

function applyAction(s, action) {
  if (action.tool === 'reschedule_session') {
    const session = s.sessions.get(action.session_id);
    if (session) session.start_ms = parseZonedDateTime(action.new_start);
  }
  s.actions.push(action);
}

function load() {
  const coaches = loadPeople('coaches.json', 'coach_id');
  const parents = loadPeople('parents.json', 'parent_id');
  state = {
    students: loadStudents(),
    parents,
    coaches,
    sessions: loadSessions(),
    progressLogs: loadProgressLogs(),
    faqs: loadFaqs(),
    roadmaps: loadRoadmaps(),
    actions: [],
  };
  for (const action of readActionsLog()) applyAction(state, action);
  return state;
}

function getState() {
  return state || load();
}

/** Restore the original data and clear the action log. */
function reset() {
  if (fs.existsSync(ACTIONS_LOG_PATH)) fs.unlinkSync(ACTIONS_LOG_PATH);
  return load();
}

/** Write an action to disk first, then apply it in memory, so the two never disagree. */
function recordAction(action) {
  fs.appendFileSync(ACTIONS_LOG_PATH, JSON.stringify(action) + '\n');
  applyAction(getState(), action);
}

/** Next id like T-0001 / FB-0001, counted from the action log. */
function nextId(tool, prefix) {
  const n = getState().actions.filter((a) => a.tool === tool).length + 1;
  return `${prefix}-${String(n).padStart(4, '0')}`;
}

module.exports = { getState, load, reset, recordAction, nextId, normId, nameKey, ACTIONS_LOG_PATH };
