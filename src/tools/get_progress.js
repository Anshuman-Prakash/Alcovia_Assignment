'use strict';

const { resolveStudent } = require('../access');
const { getState } = require('../store');
const { ToolError } = require('../errors');
const { isStrictDate, TODAY } = require('../time');
const { STUDENT_ID } = require('./schemas');

const DATE = (what) => ({
  type: 'string',
  maxLength: 10,
  description: `Optional. ${what} date, inclusive, as YYYY-MM-DD.`,
});

module.exports = {
  name: 'get_progress',
  description:
    "Get the dated progress entries coaches logged for a student, sorted by date, earliest first. Use it for " +
    '"how has she been doing this month?" or "what happened last week?". from and to are optional and inclusive ' +
    `(YYYY-MM-DD). Today is ${TODAY}; turn phrases like "this month" into dates yourself. ` +
    'An empty list means nothing was logged in that range: say that, do not invent progress. ' +
    'Errors: invalid_request for a bad date or from after to; forbidden means the user may not see this student.',
  input_schema: {
    type: 'object',
    properties: { student_id: STUDENT_ID, from: DATE('Start'), to: DATE('End') },
    additionalProperties: false,
  },
  handler({ caller }, args) {
    const student = resolveStudent(caller, args.student_id);
    for (const key of ['from', 'to']) {
      if (args[key] !== undefined && !isStrictDate(args[key])) {
        throw new ToolError('invalid_request', `"${key}" must be a real date in YYYY-MM-DD format.`);
      }
    }
    if (args.from && args.to && args.from > args.to) {
      throw new ToolError('invalid_request', '"from" must be on or before "to".');
    }
    const entries = getState()
      .progressLogs.filter(
        (l) =>
          l.student_id === student.student_id &&
          (!args.from || l.date >= args.from) &&
          (!args.to || l.date <= args.to)
      )
      .sort((a, b) => a.date.localeCompare(b.date) || a.log_id.localeCompare(b.log_id))
      .map((l) => ({ log_id: l.log_id, student_id: l.student_id, date: l.date, text: l.text }));
    return { entries };
  },
};
