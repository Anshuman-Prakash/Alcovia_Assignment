'use strict';

const { accessibleStudents } = require('../access');
const { nameKey } = require('../store');
const { studentView } = require('../views');

module.exports = {
  name: 'list_students',
  description:
    'List the students the current user is allowed to act for: a teen sees only themselves, a parent sees ' +
    'their own children, a coach sees their assigned students. Use it to find a student_id before calling ' +
    'other tools, or to turn a first name the user mentions ("how is Aarav doing?") into an id. ' +
    'The optional "name" filter is a case-insensitive match on any part of the full name. ' +
    'If more than one student matches, ask the user which one they mean; never pick one yourself. ' +
    'An empty list means no student this user can access has that name: say so, do not guess.',
  input_schema: {
    type: 'object',
    properties: {
      name: {
        type: 'string',
        maxLength: 100,
        description: 'Optional. Full or partial student name, e.g. "Aarav" or "aarav mehta".',
      },
    },
    additionalProperties: false,
  },
  handler({ caller }, args) {
    let students = accessibleStudents(caller);
    if (args.name) {
      const query = nameKey(args.name);
      students = students.filter((s) => s.name_key.includes(query));
    }
    return { students: students.map(studentView) };
  },
};
