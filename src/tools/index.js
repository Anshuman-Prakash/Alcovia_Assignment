'use strict';

// Registry: every tool's name, LLM-facing description, JSON schema and handler.

const tools = [
  require('./list_students'),
  require('./get_roadmap'),
  require('./list_sessions'),
  require('./get_progress'),
  require('./search_faqs'),
  require('./reschedule_session'),
  require('./escalate_to_coach'),
  require('./log_feedback'),
];

const byName = new Map(tools.map((t) => [t.name, t]));

module.exports = { tools, byName };
