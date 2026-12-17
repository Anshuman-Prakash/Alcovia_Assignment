'use strict';

const { resolveStudent } = require('../access');
const { nextId, recordAction } = require('../store');
const { NOW_ISO } = require('../time');
const { STUDENT_ID } = require('./schemas');

module.exports = {
  name: 'log_feedback',
  description:
    'Record feedback or a complaint about the programme (a session, a workshop, a mentor, the app) for the ' +
    'Alcovia team to review. Use it when the user wants to share an opinion or report a problem. It does not ' +
    'notify anyone and does not create a task; if the user needs a person to act (for example a worry about ' +
    "the student's wellbeing, or a mentor change), use escalate_to_coach instead. " +
    "Pass the user's feedback in their own words; do not add things they did not say. " +
    'Errors: invalid_request for empty or too long text; forbidden means the user may not act for this student.',
  input_schema: {
    type: 'object',
    properties: {
      student_id: STUDENT_ID,
      text: {
        type: 'string',
        minLength: 5,
        maxLength: 2000,
        description: "The feedback in the user's own words (5-2000 characters).",
      },
    },
    required: ['text'],
    additionalProperties: false,
  },
  handler({ caller }, args) {
    const student = resolveStudent(caller, args.student_id);
    const feedback = { feedback_id: nextId('log_feedback', 'FB'), student_id: student.student_id };
    recordAction({
      tool: 'log_feedback',
      at: NOW_ISO,
      caller_id: caller.id,
      role: caller.role,
      ...feedback,
      text: args.text,
    });
    return { feedback };
  },
};
