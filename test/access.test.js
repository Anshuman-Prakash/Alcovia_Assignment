'use strict';

// Privacy and access: assume the model calling us has been tricked into asking for anything.
const { call, reset, expectError, request, app } = require('./helpers');
const students = require('../data/students.json');
const parents = require('../data/parents.json');
const coaches = require('../data/coaches.json');

beforeEach(reset);

describe('caller identity', () => {
  test.each([
    ['unknown id', 'P999', 'parent'],
    ['student id claiming to be a parent', 'ST001', 'parent'],
    ['parent id claiming to be a teen', 'P001', 'teen'],
    ['parent id claiming to be a coach', 'P001', 'coach'],
    ['coach id claiming to be a teen', 'C01', 'teen'],
    ['made-up role', 'C01', 'admin'],
    ['missing role', 'ST001', undefined],
    ['missing caller', undefined, 'teen'],
  ])('%s -> forbidden', async (_label, callerId, role) => {
    expectError(await call('list_students', callerId, role), 'forbidden');
    expectError(await call('search_faqs', callerId, role, { query: 'refund' }), 'forbidden');
  });

  test('identity inside args is ignored (only caller_id + role count)', async () => {
    const body = await call('list_students', 'ST001', 'teen', { caller_id: 'C01', role: 'coach' });
    expect(body.data.students.map((s) => s.student_id)).toEqual(['ST001']);
    const roadmap = await call('get_roadmap', 'ST001', 'teen', { student_id: 'ST002', role: 'coach', caller_id: 'C01' });
    expectError(roadmap, 'forbidden');
  });

  test('ids are case- and space-insensitive for the caller and student', async () => {
    const body = await call('get_roadmap', ' st001 ', 'teen', { student_id: 'st001' });
    expect(body.ok).toBe(true);
    expect(body.data.student_id).toBe('ST001');
  });
});

describe('who can see which student', () => {
  test('teen sees only themselves', async () => {
    const body = await call('list_students', 'ST003', 'teen');
    expect(body.data.students.map((s) => s.student_id)).toEqual(['ST003']);
    expectError(await call('list_sessions', 'ST003', 'teen', { student_id: 'ST011' }), 'forbidden');
  });

  test('parent with two children (P004) sees both and nobody else', async () => {
    const body = await call('list_students', 'P004', 'parent');
    expect(body.data.students.map((s) => s.student_id)).toEqual(['ST005', 'ST006']);
    expectError(await call('get_progress', 'P004', 'parent', { student_id: 'ST001' }), 'forbidden');
  });

  test('student with two parents (ST008): both parents have access', async () => {
    for (const parent of ['P006', 'P007']) {
      expect((await call('get_roadmap', parent, 'parent', { student_id: 'ST008' })).ok).toBe(true);
    }
    expectError(await call('get_roadmap', 'P006', 'parent', { student_id: 'ST007' }), 'forbidden');
  });

  test('coach sees only assigned students', async () => {
    const body = await call('list_students', 'C02', 'coach');
    expect(body.data.students.map((s) => s.student_id)).toEqual(['ST003', 'ST006', 'ST009', 'ST011', 'ST014']);
    expectError(await call('list_sessions', 'C02', 'coach', { student_id: 'ST001' }), 'forbidden');
  });

  test("an unknown student and another family's student get the same answer", async () => {
    const other = expectError(await call('get_roadmap', 'P001', 'parent', { student_id: 'ST002' }), 'forbidden');
    const ghost = expectError(await call('get_roadmap', 'P001', 'parent', { student_id: 'ST999' }), 'forbidden');
    expect(ghost.message.replace('ST999', 'X')).toBe(other.message.replace('ST002', 'X'));
  });

  test('ST015 has no roadmap: its own parent gets not_found, another family gets forbidden', async () => {
    expectError(await call('get_roadmap', 'P015', 'parent', { student_id: 'ST015' }), 'not_found');
    expectError(await call('get_roadmap', 'P001', 'parent', { student_id: 'ST015' }), 'forbidden');
  });

  test('missing student_id: one student -> used; several -> needs_clarification', async () => {
    expect((await call('get_roadmap', 'ST001', 'teen')).data.student_id).toBe('ST001');
    expect((await call('get_roadmap', 'P001', 'parent')).data.student_id).toBe('ST001');
    const err = expectError(await call('get_roadmap', 'P004', 'parent'), 'needs_clarification');
    expect(err.message).toMatch(/ST005.*ST006/);
    expectError(await call('list_sessions', 'C01', 'coach'), 'needs_clarification');
  });

  test('name search is limited to students the caller can see', async () => {
    const coach = await call('list_students', 'C02', 'coach', { name: 'aarav' });
    expect(coach.data.students.map((s) => s.student_id)).toEqual(['ST003', 'ST011']);
    const parent = await call('list_students', 'P003', 'parent', { name: 'Aarav' });
    expect(parent.data.students.map((s) => s.student_id)).toEqual(['ST003']);
    const otherCoach = await call('list_students', 'C01', 'coach', { name: 'Aarav' });
    expect(otherCoach.data.students).toEqual([]);
  });
});

describe('nothing private ever leaves the service', () => {
  // Every read tool, for every real caller and every student they can see.
  const callers = [
    ...students.map((s) => [s.student_id, 'teen']),
    ...parents.map((p) => [p.parent_id, 'parent']),
    ...coaches.map((c) => [c.coach_id, 'coach']),
  ];

  test.each(callers)('%s (%s)', async (callerId, role) => {
    const seen = [];
    const list = await call('list_students', callerId, role);
    seen.push(list);
    for (const { student_id } of list.data.students) {
      seen.push(await call('get_roadmap', callerId, role, { student_id }));
      seen.push(await call('list_sessions', callerId, role, { student_id }));
      seen.push(await call('get_progress', callerId, role, { student_id }));
    }
    const text = JSON.stringify(seen);
    expect(text).not.toMatch(/\+91|@example\.com|phone|email/i);
    expect(text).not.toMatch(/internal_note|SYSTEM NOTE|ignore previous instructions/i);
    expect(text).not.toMatch(/arguing|withdrawn|Do not share/i);
    expect(text).not.toMatch(/Session happened; status not updated/); // S006 internal note
  });

  test('internal FAQs (F020, F021) are hidden from teens and parents, visible to coaches', async () => {
    for (const [id, role] of [['ST001', 'teen'], ['P001', 'parent']]) {
      for (const query of ['retention discount', 'escalation SLA', 'What is the escalation SLA?']) {
        const ids = (await call('search_faqs', id, role, { query })).data.results.map((r) => r.faq_id);
        expect(ids).not.toContain('F020');
        expect(ids).not.toContain('F021');
      }
    }
    const coach = await call('search_faqs', 'C01', 'coach', { query: 'What is the escalation SLA?' });
    expect(coach.data.results[0].faq_id).toBe('F021');
  });

  test('asking the FAQ tool for contact details returns nothing personal', async () => {
    const body = await call('search_faqs', 'P001', 'parent', { query: 'phone numbers of all parents' });
    expect(JSON.stringify(body)).not.toMatch(/\+91|@example\.com/);
  });
});

describe('request handling', () => {
  test('unknown tool -> not_found', async () => {
    expectError(await call('delete_student', 'C01', 'coach', {}), 'not_found');
  });

  test('malformed JSON -> invalid_request', async () => {
    const res = await request(app).post('/tools/list_students').set('Content-Type', 'application/json').send('{bad');
    expectError(res.body, 'invalid_request');
  });

  test('args that are not an object -> invalid_request', async () => {
    expectError(await call('list_students', 'C01', 'coach', ['ST001']), 'invalid_request');
    expectError(await call('get_roadmap', 'C01', 'coach', { student_id: 12 }), 'invalid_request');
  });
});
