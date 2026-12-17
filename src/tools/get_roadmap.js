'use strict';

const { resolveStudent } = require('../access');
const { getState } = require('../store');
const { ToolError } = require('../errors');
const { TODAY } = require('../time');
const { STUDENT_ID } = require('./schemas');

module.exports = {
  name: 'get_roadmap',
  description:
    "Get a student's roadmap: their goals for the year and the milestones under each goal, with status " +
    '(done, in_progress, not_started) and due_date (YYYY-MM-DD). Use it for questions like "what is left on ' +
    'my roadmap?" or "is she on track?". ' +
    `Statuses are as of the roadmap's updated_at date. Today is ${TODAY}: a milestone that is not done and whose ` +
    'due_date is before today is overdue, so say so. Progress entries newer than updated_at (see get_progress) ' +
    'may be more current than a status here; if they disagree, tell the user both and do not pick one. ' +
    'Errors: not_found means this student has no roadmap yet (do not describe an empty plan); ' +
    'forbidden means the user may not see this student.',
  input_schema: {
    type: 'object',
    properties: { student_id: STUDENT_ID },
    additionalProperties: false,
  },
  handler({ caller }, args) {
    const student = resolveStudent(caller, args.student_id);
    const roadmap = getState().roadmaps.get(student.student_id);
    if (!roadmap || !Array.isArray(roadmap.goals) || roadmap.goals.length === 0) {
      throw new ToolError(
        'not_found',
        `${student.name} (${student.student_id}) does not have a roadmap yet. It is usually set up with the ` +
          'coach after joining. Do not describe any goals.'
      );
    }
    return {
      student_id: student.student_id,
      updated_at: roadmap.updated_at,
      goals: roadmap.goals.map((g) => ({
        goal_id: g.goal_id,
        title: g.title,
        milestones: (g.milestones || []).map((m) => ({
          milestone_id: m.milestone_id,
          title: m.title,
          status: m.status,
          due_date: m.due_date,
        })),
      })),
    };
  },
};
