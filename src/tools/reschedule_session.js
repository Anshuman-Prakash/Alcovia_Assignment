'use strict';

const { canActFor } = require('../access');
const { getState, normId, recordAction } = require('../store');
const { ToolError } = require('../errors');
const {
  NOW_MS, NOW_ISO, HOUR_MS, DAY_MS, classifyDateTimeInput, formatIST, istParts, isInWinterBreak,
} = require('../time');
const { sessionView } = require('../views');

// Policy (FAQ F017, current; F002 is the outdated version) and F016 (winter break).
const MIN_NOTICE_HOURS = 12;
const MAX_RESCHEDULES_PER_MONTH = 3;
const MAX_DAYS_AHEAD = 90;
const EARLIEST_START_MIN = 8 * 60; // 08:00 IST
const LATEST_END_MIN = 21 * 60; // sessions must end by 21:00 IST

const fail = (code, message) => {
  throw new ToolError(code, message);
};

function reschedulesThisMonth(studentId) {
  const { year, month } = istParts(NOW_MS);
  return getState().actions.filter((a) => {
    if (a.tool !== 'reschedule_session' || a.student_id !== studentId) return false;
    const at = istParts(Date.parse(a.at));
    return at.year === year && at.month === month;
  }).length;
}

function overlaps(aStart, aMin, bStart, bMin) {
  return aStart < bStart + bMin * 60000 && bStart < aStart + aMin * 60000;
}

function parseNewStart(input) {
  const parsed = classifyDateTimeInput(input);
  if (parsed.ms !== undefined) return parsed.ms;
  const messages = {
    vague: `"${input}" is not a specific date and time. Ask the user for the exact date and time, then send it as ISO 8601 with offset, e.g. 2026-12-28T17:30:00+05:30.`,
    no_time: `"${input}" has a date but no time. Ask the user what time they want.`,
    no_zone: `"${input}" has no time zone. Add the offset, e.g. +05:30 for India time.`,
    invalid: `"${input}" is not a valid ISO 8601 date-time. Use the form 2026-12-28T17:30:00+05:30.`,
  };
  const code = parsed.problem === 'vague' || parsed.problem === 'no_time' ? 'needs_clarification' : 'invalid_request';
  return fail(code, messages[parsed.problem]);
}

module.exports = {
  name: 'reschedule_session',
  description:
    'Move one scheduled session to a new start time. This really changes the family\'s calendar, so only call ' +
    'it after the user has clearly confirmed the exact session and the exact new date and time. ' +
    'Never guess a session_id: get it from list_sessions (status="upcoming"). ' +
    'new_datetime must be ISO 8601 with a time zone offset, e.g. "2026-12-28T17:30:00+05:30"; if the user said ' +
    'something vague like "Thursday evening", ask them for the exact time first. ' +
    `Rules (it is now ${NOW_ISO}): only sessions with status "scheduled" that have not started can be moved; ` +
    `the current start must be at least ${MIN_NOTICE_HOURS} hours away; the new time must be at least ` +
    `${MIN_NOTICE_HOURS} hours from now and within ${MAX_DAYS_AHEAD} days, between 08:00 and 21:00 India time, ` +
    'not during the winter break (30 Dec to 3 Jan), and must not clash with another session of the student or ' +
    `the mentor; at most ${MAX_RESCHEDULES_PER_MONTH} reschedules per student per calendar month; students whose ` +
    'programme is paused cannot reschedule. Returns the updated session. ' +
    'Errors: invalid_request explains which rule failed (tell the user, do not retry blindly); ' +
    'needs_clarification means you must ask the user for an exact date and time; forbidden means the user may ' +
    'not change this session (or the monthly limit is reached / the programme is paused); not_found means no ' +
    'session has that id.',
  input_schema: {
    type: 'object',
    properties: {
      session_id: { type: 'string', maxLength: 20, description: 'The session to move, e.g. "S005".' },
      new_datetime: {
        type: 'string',
        maxLength: 40,
        description: 'New start time, ISO 8601 with offset, e.g. "2026-12-28T17:30:00+05:30".',
      },
    },
    required: ['session_id', 'new_datetime'],
    additionalProperties: false,
  },
  handler({ caller }, args) {
    const { sessions, students } = getState();
    const session = sessions.get(normId(args.session_id));
    if (!session) fail('not_found', `No session with id "${args.session_id}". Use list_sessions to find the right id.`);
    if (!canActFor(caller, session.student_id)) {
      fail('forbidden', 'This caller cannot change this session. Do not retry with other session ids.');
    }
    const student = students.get(session.student_id);

    // Who and how often
    if (student.status === 'paused') {
      fail('forbidden', `${student.name}'s programme is paused, so sessions cannot be rescheduled. The coach can help.`);
    }
    if (reschedulesThisMonth(student.student_id) >= MAX_RESCHEDULES_PER_MONTH) {
      fail('forbidden', `${student.name} has already rescheduled ${MAX_RESCHEDULES_PER_MONTH} sessions this month, the monthly limit.`);
    }

    // The session as it is now
    if (session.status !== 'scheduled') {
      fail('invalid_request', `Session ${session.session_id} is ${session.status} and cannot be rescheduled.`);
    }
    if (session.start_ms <= NOW_MS) {
      fail(
        'invalid_request',
        `Session ${session.session_id} was due to start at ${formatIST(session.start_ms)}, which is already past. ` +
          'Its status was never confirmed; ask the coach to check it rather than moving it.'
      );
    }
    if (session.start_ms - NOW_MS < MIN_NOTICE_HOURS * HOUR_MS) {
      fail(
        'invalid_request',
        `Session ${session.session_id} starts at ${formatIST(session.start_ms)}, less than ${MIN_NOTICE_HOURS} hours ` +
          'from now, so it is too late to reschedule. The user can contact the coach.'
      );
    }

    // The new time
    const newStart = parseNewStart(args.new_datetime);
    const newEnd = newStart + session.duration_min * 60000;
    const { minutesOfDay } = istParts(newStart);
    if (newStart === session.start_ms) {
      fail('invalid_request', `Session ${session.session_id} is already at ${formatIST(newStart)}. Nothing was changed.`);
    }
    if (newStart - NOW_MS < MIN_NOTICE_HOURS * HOUR_MS) {
      fail('invalid_request', `The new time must be at least ${MIN_NOTICE_HOURS} hours from now (${NOW_ISO}).`);
    }
    if (newStart - NOW_MS > MAX_DAYS_AHEAD * DAY_MS) {
      fail('invalid_request', `The new time must be within ${MAX_DAYS_AHEAD} days from now.`);
    }
    if (isInWinterBreak(newStart) || isInWinterBreak(newEnd - 1)) {
      fail('invalid_request', 'There are no sessions during the winter break (30 December to 3 January). Pick another date.');
    }
    if (minutesOfDay < EARLIEST_START_MIN || minutesOfDay + session.duration_min > LATEST_END_MIN) {
      fail('invalid_request', 'Sessions must start at or after 08:00 and end by 21:00 India time (+05:30).');
    }
    for (const other of sessions.values()) {
      if (other === session || other.status !== 'scheduled') continue;
      const sameStudent = other.student_id === session.student_id;
      const sameMentor = other.mentor_id && other.mentor_id === session.mentor_id;
      if ((sameStudent || sameMentor) && overlaps(newStart, session.duration_min, other.start_ms, other.duration_min)) {
        fail(
          'invalid_request',
          sameStudent
            ? `The new time clashes with another of ${student.name}'s sessions at ${formatIST(other.start_ms)}.`
            : 'The mentor already has another session at that time. Pick a different time.'
        );
      }
    }

    recordAction({
      tool: 'reschedule_session',
      at: NOW_ISO,
      caller_id: caller.id,
      role: caller.role,
      student_id: student.student_id,
      session_id: session.session_id,
      old_start: formatIST(session.start_ms),
      new_start: formatIST(newStart),
    });
    return { session: sessionView(session, caller.role) };
  },
};
