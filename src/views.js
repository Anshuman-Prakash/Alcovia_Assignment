'use strict';

// The exact output shapes (see data/sample_calls.json). Building outputs field by field
// means a new field in the data can never leak out by accident.

const { formatIST } = require('./time');
const { visibleSummary } = require('./privacy');

function studentView(s) {
  return { student_id: s.student_id, name: s.name, grade: s.grade, coach_id: s.coach_id, status: s.status };
}

function sessionView(s, role) {
  return {
    session_id: s.session_id,
    student_id: s.student_id,
    type: s.type,
    mentor_name: s.mentor_name,
    start: formatIST(s.start_ms),
    duration_min: s.duration_min,
    status: s.status,
    summary: visibleSummary(s.summary_for_family, role),
  };
}

module.exports = { studentView, sessionView };
