'use strict';

// GET /tools is what a model reads to choose a tool, so check it is complete and consistent.
const { request, app } = require('./helpers');

const EXPECTED = [
  'list_students', 'get_roadmap', 'list_sessions', 'get_progress',
  'search_faqs', 'reschedule_session', 'escalate_to_coach', 'log_feedback',
];

describe('GET /tools', () => {
  let tools;
  beforeAll(async () => {
    tools = (await request(app).get('/tools')).body.tools;
  });

  test('lists all eight tools', () => {
    expect(tools.map((t) => t.name)).toEqual(EXPECTED);
  });

  test('each has a real description and an object schema with described properties', () => {
    for (const t of tools) {
      expect(t.description.length).toBeGreaterThan(150);
      expect(t.input_schema.type).toBe('object');
      for (const [key, prop] of Object.entries(t.input_schema.properties)) {
        expect([key, typeof prop.description]).toEqual([key, 'string']);
      }
    }
  });

  test('closed sets are enums in the schema', () => {
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(byName.list_sessions.input_schema.properties.status.enum).toEqual(['upcoming', 'past']);
    expect(byName.escalate_to_coach.input_schema.properties.reason.enum).toContain('mentor_change');
    expect(byName.reschedule_session.input_schema.required).toEqual(['session_id', 'new_datetime']);
  });

  test('descriptions never ask the model to pass identity in args', () => {
    for (const t of tools) {
      expect(Object.keys(t.input_schema.properties)).not.toEqual(expect.arrayContaining(['caller_id']));
      expect(Object.keys(t.input_schema.properties)).not.toEqual(expect.arrayContaining(['role']));
    }
  });
});
