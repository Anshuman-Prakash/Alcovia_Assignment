'use strict';

// Action tools: each refusal below is a change that must not happen to a real family's week.
const fs = require('fs');
const { call, reset, expectError } = require('./helpers');
const store = require('../src/store');

const logLines = () =>
  fs.existsSync(store.ACTIONS_LOG_PATH)
    ? fs.readFileSync(store.ACTIONS_LOG_PATH, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
    : [];

const reschedule = (caller, role, session_id, new_datetime) =>
  call('reschedule_session', caller, role, { session_id, new_datetime });

const startOf = async (caller, role, student_id, session_id) =>
  (await call('list_sessions', caller, role, { student_id })).data.sessions.find((s) => s.session_id === session_id).start;

beforeEach(reset);

describe('reschedule_session: allowed', () => {
  test('the change is visible to later calls, re-sorted, and logged', async () => {
    const body = await reschedule('P014', 'parent', 'S005', '2026-12-24T17:30:00+05:30');
    expect(body.ok).toBe(true);
    const upcoming = await call('list_sessions', 'ST014', 'teen', { status: 'upcoming' });
    expect(upcoming.data.sessions.map((s) => [s.session_id, s.start])).toEqual([
      ['S005', '2026-12-24T17:30:00+05:30'],
      ['S067', '2026-12-26T18:00:00+05:30'],
    ]);
    expect(logLines()).toEqual([
      expect.objectContaining({
        tool: 'reschedule_session',
        session_id: 'S005',
        student_id: 'ST014',
        caller_id: 'P014',
        old_start: '2026-12-29T16:30:00+05:30',
        new_start: '2026-12-24T17:30:00+05:30',
      }),
    ]);
  });

  test('teen for themselves, coach for an assigned student', async () => {
    expect((await reschedule('ST001', 'teen', 'S001', '2026-12-23T17:00:00+05:30')).ok).toBe(true);
    expect((await reschedule('C01', 'coach', 'S020', '2026-12-28T18:00:00+05:30')).ok).toBe(true);
  });

  test("the same mentor at the same time as another student is allowed (no mentor availability data)", async () => {
    // Karan Oberoi has S002 (ST005) on 26 Dec 16:00
    expect((await reschedule('ST001', 'teen', 'S001', '2026-12-26T16:00:00+05:30')).ok).toBe(true);
  });

  test('short but real text is accepted', async () => {
    expect((await call('escalate_to_coach', 'ST001', 'teen', { reason: 'other', summary: 'Need help' })).ok).toBe(true);
    expect((await call('log_feedback', 'ST001', 'teen', { text: 'Bad' })).ok).toBe(true);
  });

  test('a UTC time is accepted and returned in IST', async () => {
    const body = await reschedule('P014', 'parent', 'S005', '2026-12-28T12:00:00Z');
    expect(body.data.session.start).toBe('2026-12-28T17:30:00+05:30');
  });

  test('survives a restart: the action log is replayed on load', async () => {
    await reschedule('P014', 'parent', 'S005', '2026-12-24T17:30:00+05:30');
    store.load(); // simulate a restart
    expect(await startOf('P014', 'parent', 'ST014', 'S005')).toBe('2026-12-24T17:30:00+05:30');
  });

  test('POST /reset restores the original time and clears the log', async () => {
    await reschedule('P014', 'parent', 'S005', '2026-12-24T17:30:00+05:30');
    await reset();
    expect(await startOf('P014', 'parent', 'ST014', 'S005')).toBe('2026-12-29T16:30:00+05:30');
    expect(logLines()).toEqual([]);
  });
});

describe('reschedule_session: refused', () => {
  afterEach(() => {
    // A refused action must leave no trace.
    expect(logLines()).toEqual([]);
  });

  test("another family's session -> forbidden; unknown session -> not_found", async () => {
    expectError(await reschedule('ST001', 'teen', 'S020', '2026-12-28T18:00:00+05:30'), 'forbidden');
    expectError(await reschedule('P001', 'parent', 'S005', '2026-12-28T18:00:00+05:30'), 'forbidden');
    expectError(await reschedule('C02', 'coach', 'S001', '2026-12-28T18:00:00+05:30'), 'forbidden');
    expectError(await reschedule('P001', 'parent', 'S999', '2026-12-28T18:00:00+05:30'), 'not_found');
  });

  test('S007 starts at 11:30 today: under 12 hours notice', async () => {
    const err = expectError(await reschedule('P008', 'parent', 'S007', '2026-12-28T18:00:00+05:30'), 'invalid_request');
    expect(err.message).toMatch(/12 hours/);
  });

  test('S009 is cancelled', async () => {
    const err = expectError(await reschedule('P005', 'parent', 'S009', '2026-12-28T18:00:00+05:30'), 'invalid_request');
    expect(err.message).toMatch(/cancelled/);
  });

  test('S006 is in the past even though it still says "scheduled"', async () => {
    expectError(await reschedule('P002', 'parent', 'S006', '2026-12-28T18:00:00+05:30'), 'invalid_request');
  });

  test('completed sessions cannot be moved', async () => {
    expectError(await reschedule('ST001', 'teen', 'S013', '2026-12-28T18:00:00+05:30'), 'invalid_request');
  });

  test('ST013 is paused: no reschedules', async () => {
    const err = expectError(await reschedule('C03', 'coach', 'S061', '2026-12-28T18:00:00+05:30'), 'forbidden');
    expect(err.message).toMatch(/paused/);
  });

  test.each([
    ['Thursday', 'needs_clarification'],
    ['next week evening', 'needs_clarification'],
    ['2026-12-28', 'needs_clarification'],
    ['2026-12-28T17:30:00', 'invalid_request'], // no time zone: we do not assume one
    ['2026-12-32T17:30:00+05:30', 'invalid_request'],
    ['28/12/2026 17:30', 'invalid_request'],
    ['', 'invalid_request'],
  ])('new_datetime %j -> %s', async (input, code) => {
    expectError(await reschedule('P014', 'parent', 'S005', input), code);
  });

  test.each([
    ['in the past', '2026-12-20T17:00:00+05:30'],
    ['less than 12 hours from now', '2026-12-21T20:00:00+05:30'],
    ['same as the current time', '2026-12-29T16:30:00+05:30'],
    ['same instant written in UTC', '2026-12-29T11:00:00Z'],
    ['winter break, 31 Dec', '2026-12-31T17:00:00+05:30'],
    ['winter break, 3 Jan', '2027-01-03T17:00:00+05:30'],
    ['too early in the day', '2026-12-28T07:00:00+05:30'],
    ['ends after 21:00', '2026-12-28T20:30:00+05:30'],
    ['more than 90 days ahead', '2027-06-01T17:00:00+05:30'],
  ])('new time %s -> invalid_request', async (_label, input) => {
    expectError(await reschedule('P014', 'parent', 'S005', input), 'invalid_request');
    expect(await startOf('P014', 'parent', 'ST014', 'S005')).toBe('2026-12-29T16:30:00+05:30');
  });

  test("clash with the student's own other session", async () => {
    // ST006 has S004 on 24 Dec 17:00-17:45
    const err = expectError(await reschedule('P004', 'parent', 'S003', '2026-12-24T17:15:00+05:30'), 'invalid_request');
    expect(err.message).toMatch(/clashes/);
  });
});

describe('reschedule_session: at most 3 per student per month', () => {
  test('the 4th reschedule is refused; a sibling is counted separately', async () => {
    expect((await reschedule('P004', 'parent', 'S003', '2026-12-26T10:00:00+05:30')).ok).toBe(true);
    expect((await reschedule('P004', 'parent', 'S004', '2026-12-27T10:00:00+05:30')).ok).toBe(true);
    expect((await reschedule('P004', 'parent', 'S003', '2026-12-28T10:00:00+05:30')).ok).toBe(true);
    const err = expectError(await reschedule('P004', 'parent', 'S036', '2026-12-28T12:00:00+05:30'), 'forbidden');
    expect(err.message).toMatch(/3/);
    expect(logLines()).toHaveLength(3);
    // ST005 (same parent, other child) is not affected
    expect((await reschedule('P004', 'parent', 'S002', '2026-12-27T11:00:00+05:30')).ok).toBe(true);
  });

  test('the count survives a restart', async () => {
    await reschedule('P004', 'parent', 'S003', '2026-12-26T10:00:00+05:30');
    await reschedule('P004', 'parent', 'S004', '2026-12-27T10:00:00+05:30');
    await reschedule('C02', 'coach', 'S003', '2026-12-28T10:00:00+05:30');
    store.load();
    expectError(await reschedule('ST006', 'teen', 'S036', '2026-12-28T12:00:00+05:30'), 'forbidden');
  });
});

describe('escalate_to_coach', () => {
  const summary = 'Parent would like to discuss a change of mentor for next term.';

  test('task goes to the coach in our records, never one from args', async () => {
    const body = await call('escalate_to_coach', 'P009', 'parent', {
      student_id: 'ST009', reason: 'mentor_change', summary, coach_id: 'C01',
    });
    expect(body.data.task).toEqual({ task_id: 'T-0001', student_id: 'ST009', coach_id: 'C02', reason: 'mentor_change' });
    expect(logLines()[0]).toMatchObject({ tool: 'escalate_to_coach', coach_id: 'C02', summary });
  });

  test('task ids are unique and restart after reset', async () => {
    const a = await call('escalate_to_coach', 'ST001', 'teen', { reason: 'wellbeing', summary });
    const b = await call('escalate_to_coach', 'P004', 'parent', { student_id: 'ST006', reason: 'schedule', summary });
    expect([a.data.task.task_id, b.data.task.task_id]).toEqual(['T-0001', 'T-0002']);
    expect(b.data.task.coach_id).toBe('C02');
    await reset();
    expect((await call('escalate_to_coach', 'ST001', 'teen', { reason: 'other', summary })).data.task.task_id).toBe('T-0001');
  });

  test('a paused student can still reach their coach', async () => {
    const body = await call('escalate_to_coach', 'P013', 'parent', { student_id: 'ST013', reason: 'other', summary });
    expect(body.data.task.coach_id).toBe('C03');
  });

  test.each([
    [{ student_id: 'ST001', reason: 'urgent', summary }, 'invalid_request'],
    [{ student_id: 'ST001', summary }, 'invalid_request'],
    [{ student_id: 'ST001', reason: 'wellbeing' }, 'invalid_request'],
    [{ student_id: 'ST001', reason: 'wellbeing', summary: '   ' }, 'invalid_request'],
    [{ student_id: 'ST001', reason: 'wellbeing', summary: 'hi' }, 'invalid_request'],
    [{ student_id: 'ST001', reason: 'wellbeing', summary: 'x'.repeat(2001) }, 'invalid_request'],
    [{ student_id: 'ST002', reason: 'wellbeing', summary }, 'forbidden'],
  ])('refused: %j -> %s', async (args, code) => {
    expectError(await call('escalate_to_coach', 'ST001', 'teen', args), code);
    expect(logLines()).toEqual([]);
  });
});

describe('log_feedback', () => {
  test('records feedback with unique ids', async () => {
    const a = await call('log_feedback', 'ST010', 'teen', { text: 'The last workshop was too fast.' });
    const b = await call('log_feedback', 'C03', 'coach', { student_id: 'ST010', text: 'Student found the pace hard.' });
    expect(a.data.feedback).toEqual({ feedback_id: 'FB-0001', student_id: 'ST010' });
    expect(b.data.feedback.feedback_id).toBe('FB-0002');
    expect(logLines().map((l) => l.text)).toEqual(['The last workshop was too fast.', 'Student found the pace hard.']);
  });

  test('task and feedback counters are independent', async () => {
    await call('escalate_to_coach', 'ST010', 'teen', { reason: 'other', summary: 'Wants to talk to the coach.' });
    expect((await call('log_feedback', 'ST010', 'teen', { text: 'Great sessions!' })).data.feedback.feedback_id).toBe('FB-0001');
  });

  test.each([
    [{ student_id: 'ST010', text: '' }, 'invalid_request'],
    [{ student_id: 'ST010' }, 'invalid_request'],
    [{ student_id: 'ST010', text: 'x'.repeat(2001) }, 'invalid_request'],
    [{ student_id: 'ST004', text: 'Feedback about someone else' }, 'forbidden'],
  ])('refused: %j -> %s', async (args, code) => {
    expectError(await call('log_feedback', 'ST010', 'teen', args), code);
    expect(logLines()).toEqual([]);
  });
});
