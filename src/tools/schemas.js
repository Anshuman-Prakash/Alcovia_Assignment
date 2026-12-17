'use strict';

// Schema fragments shared by several tools.

const STUDENT_ID = {
  type: 'string',
  maxLength: 20,
  description:
    'The student\'s id, e.g. "ST001" (from list_students). May be left out only when the user has exactly ' +
    'one student (a teen, or a parent with one child); otherwise the tool answers needs_clarification.',
};

module.exports = { STUDENT_ID };
