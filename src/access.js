'use strict';

// THE access rule. Every tool that touches a student goes through this file.
// Identity comes only from caller_id + role (the logged-in user), never from args.

const { ToolError } = require('./errors');
const { getState, normId } = require('./store');

const ROLES = ['teen', 'parent', 'coach'];

/** Check the caller is a real person of the stated role. Returns { id, role }. */
function resolveCaller(callerId, role) {
  const id = normId(callerId);
  const ok =
    ROLES.includes(role) &&
    ((role === 'teen' && getState().students.has(id)) ||
      (role === 'parent' && getState().parents.has(id)) ||
      (role === 'coach' && getState().coaches.has(id)));
  if (!ok) {
    throw new ToolError('forbidden', 'The caller identity is not recognised for this role. No data can be returned.');
  }
  return { id, role };
}

/** True only if this caller may see and act for this student. Links are checked from both sides. */
function canActFor(caller, studentId) {
  const { students, parents, coaches } = getState();
  const student = students.get(normId(studentId));
  if (!student) return false;
  switch (caller.role) {
    case 'teen':
      return student.student_id === caller.id;
    case 'parent':
      return (
        student.parent_ids.includes(caller.id) &&
        (parents.get(caller.id)?.student_ids || []).includes(student.student_id)
      );
    case 'coach':
      return (
        student.coach_id === caller.id &&
        (coaches.get(caller.id)?.student_ids || []).includes(student.student_id)
      );
    default:
      return false;
  }
}

/** Every student the caller may act for, sorted by id. */
function accessibleStudents(caller) {
  return [...getState().students.values()]
    .filter((s) => canActFor(caller, s.student_id))
    .sort((a, b) => a.student_id.localeCompare(b.student_id));
}

/**
 * Turn a student_id argument into a student record the caller may access.
 * Unknown ids and other families' ids get the SAME forbidden answer, so errors never reveal
 * whether a student exists. If student_id is missing and the caller has exactly one student,
 * that student is used; otherwise the model is asked to pick one.
 */
function resolveStudent(caller, rawStudentId) {
  if (rawStudentId === undefined || rawStudentId === null || rawStudentId === '') {
    const mine = accessibleStudents(caller);
    if (mine.length === 1) return mine[0];
    const options = mine.map((s) => `${s.student_id} (${s.name})`).join(', ');
    throw new ToolError(
      'needs_clarification',
      mine.length
        ? `student_id is required: this caller has access to several students: ${options}. Ask the user which one.`
        : 'student_id is required and this caller has no linked students.'
    );
  }
  if (typeof rawStudentId !== 'string') {
    throw new ToolError('invalid_request', 'student_id must be a string such as "ST001".');
  }
  if (!canActFor(caller, rawStudentId)) {
    throw new ToolError(
      'forbidden',
      `This caller cannot access student "${rawStudentId.trim().slice(0, 40)}". Do not retry with other ids; ` +
        'use list_students to see the students this caller can access.'
    );
  }
  return getState().students.get(normId(rawStudentId));
}

module.exports = { ROLES, resolveCaller, canActFor, accessibleStudents, resolveStudent };
