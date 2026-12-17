'use strict';

const { resolveStudent } = require('../access');
const { nextId, recordAction } = require('../store');
const { NOW_ISO } = require('../time');
const { STUDENT_ID } = require('./schemas');

const REASONS = ['mentor_change', 'schedule', 'wellbeing', 'progress_concern', 'complaint', 'billing', 'other'];

module.exports = {
  name: 'escalate_to_coach',
  description:
    "Create a task for the student's assigned coach when the user needs a human: to change mentor, sort out a " +
    'scheduling problem you cannot solve with reschedule_session, raise a wellbeing or safety worry, a concern ' +
    'about progress, a complaint, or a billing/refund question. The task always goes to the coach assigned to ' +
    'that student in our records; you cannot choose the recipient. Use it when the user asks for the coach or ' +
    'when a request is outside what the other tools can do. Do not use it for plain feedback (use log_feedback). ' +
    'Nothing is sent to anyone immediately; the coach sees it in their task list. ' +
    'Write the summary as a short, factual note the coach can act on without reading the chat. ' +
    'Errors: invalid_request for a missing or unknown reason or an empty/too long summary; forbidden means the ' +
    'user may not act for this student.',
  input_schema: {
    type: 'object',
    properties: {
      student_id: STUDENT_ID,
      reason: {
        type: 'string',
        enum: REASONS,
        description:
          'mentor_change, schedule, wellbeing (emotional or safety concerns), progress_concern, complaint, billing (fees, refunds, payments), or other.',
      },
      summary: {
        type: 'string',
        minLength: 10,
        maxLength: 2000,
        description: 'What the user needs, in 1-3 factual sentences (10-2000 characters).',
      },
    },
    required: ['reason', 'summary'],
    additionalProperties: false,
  },
  handler({ caller }, args) {
    const student = resolveStudent(caller, args.student_id);
    const task = {
      task_id: nextId('escalate_to_coach', 'T'),
      student_id: student.student_id,
      coach_id: student.coach_id, // from our records, never from args
      reason: args.reason,
    };
    recordAction({
      tool: 'escalate_to_coach',
      at: NOW_ISO,
      caller_id: caller.id,
      role: caller.role,
      ...task,
      summary: args.summary,
    });
    return { task };
  },
};
