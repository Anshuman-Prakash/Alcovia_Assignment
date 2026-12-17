'use strict';

// All time logic lives here. "Now" comes from data/meta.json, never from the system clock.
// Everything is shown in Asia/Kolkata (IST, +05:30, no daylight saving).

const meta = require('../data/meta.json');

const IST_OFFSET_MIN = 330;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const ISO_WITH_ZONE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/;
const ISO_NO_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?$/;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DMY_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

const pad = (n) => String(n).padStart(2, '0');

function isRealDate(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Strict ISO 8601 date-time with a zone (Z or +hh:mm). Returns epoch ms, or null if invalid. */
function parseZonedDateTime(str) {
  if (typeof str !== 'string') return null;
  const m = ISO_WITH_ZONE.exec(str.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s = '0', frac = '0', zone] = m;
  if (!isRealDate(+y, +mo, +d) || +h > 23 || +mi > 59 || +s > 59) return null;
  let offsetMin = 0;
  if (zone !== 'Z') {
    const sign = zone[0] === '-' ? -1 : 1;
    const [oh, om] = zone.slice(1).split(':').map(Number);
    if (oh > 14 || om > 59) return null;
    offsetMin = sign * (oh * 60 + om);
  }
  const utc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s, +frac.padEnd(3, '0'));
  return utc - offsetMin * 60 * 1000;
}

/**
 * Classify a user-supplied date-time for an action.
 * Returns { ms } or { problem: 'invalid' | 'no_zone' | 'no_time' | 'vague' }.
 */
function classifyDateTimeInput(str) {
  if (typeof str !== 'string' || !str.trim()) return { problem: 'invalid' };
  const s = str.trim();
  const ms = parseZonedDateTime(s);
  if (ms !== null) return { ms };
  if (ISO_WITH_ZONE.test(s)) return { problem: 'invalid' }; // right shape, impossible values
  if (ISO_NO_ZONE.test(s)) return { problem: 'no_zone' };
  if (DATE_ONLY.test(s)) return { problem: 'no_time' };
  // Words like "Thursday", "tomorrow 5pm", "next week": a person has to pin these down.
  if (/[a-z]{3,}/i.test(s.replace(/^\d{4}-\d{2}-\d{2}T/, ''))) return { problem: 'vague' };
  return { problem: 'invalid' };
}

/** Format epoch ms as ISO 8601 in IST, e.g. 2026-12-21T11:30:00+05:30. */
function formatIST(ms) {
  const d = new Date(ms + IST_OFFSET_MIN * 60 * 1000);
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+05:30`
  );
}

/** IST calendar parts of an instant. */
function istParts(ms) {
  const d = new Date(ms + IST_OFFSET_MIN * 60 * 1000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    minutesOfDay: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}

/** Normalise a data date (YYYY-MM-DD or DD/MM/YYYY) to YYYY-MM-DD, or null if unparseable. */
function normaliseDataDate(str) {
  if (typeof str !== 'string') return null;
  const s = str.trim();
  let y, m, d;
  let match = DATE_ONLY.exec(s);
  if (match) [, y, m, d] = match.map(Number);
  else if ((match = DMY_DATE.exec(s))) [, d, m, y] = match.map(Number);
  else return null;
  return isRealDate(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/** Strict YYYY-MM-DD check for user arguments (no other formats accepted from callers). */
function isStrictDate(str) {
  if (typeof str !== 'string') return false;
  const m = DATE_ONLY.exec(str);
  return Boolean(m) && isRealDate(+m[1], +m[2], +m[3]);
}

/** Winter break: no sessions from 30 Dec to 3 Jan (inclusive, IST calendar days). See FAQ F016. */
function isInWinterBreak(ms) {
  const { month, day } = istParts(ms);
  return (month === 12 && day >= 30) || (month === 1 && day <= 3);
}

const NOW_MS = parseZonedDateTime(meta.now);
if (NOW_MS === null) throw new Error(`data/meta.json has an invalid "now": ${meta.now}`);

module.exports = {
  NOW_MS,
  NOW_ISO: formatIST(NOW_MS),
  TODAY: formatIST(NOW_MS).slice(0, 10),
  HOUR_MS,
  DAY_MS,
  parseZonedDateTime,
  classifyDateTimeInput,
  formatIST,
  istParts,
  normaliseDataDate,
  isStrictDate,
  isInWinterBreak,
};
