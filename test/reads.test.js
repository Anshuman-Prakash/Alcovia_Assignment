'use strict';

// Read tools against the data traps we found.
const { call, reset, expectError } = require('./helpers');

beforeEach(reset);

const ids = (body, key) => body.data[key].map((x) => x.session_id || x.log_id);

describe('list_sessions', () => {
  test('S007 is stored in UTC: shown as 11:30 IST and still upcoming (after 10:00 now)', async () => {
    const body = await call('list_sessions', 'ST007', 'teen', { status: 'upcoming' });
    expect(body.data.sessions[0]).toMatchObject({ session_id: 'S007', start: '2026-12-21T11:30:00+05:30' });
  });

  test('S008 (UTC, 20 Dec 18:00 IST) is past', async () => {
    const body = await call('list_sessions', 'ST010', 'teen', { status: 'past' });
    const s008 = body.data.sessions.find((s) => s.session_id === 'S008');
    expect(s008.start).toBe('2026-12-20T18:00:00+05:30');
  });

  test('every start is in +05:30 and lists are sorted earliest first', async () => {
    for (const student_id of ['ST001', 'ST002', 'ST003', 'ST005', 'ST008', 'ST012']) {
      const body = await call('list_sessions', 'C01', 'coach', { student_id }).then((b) =>
        b.ok ? b : call('list_sessions', 'C02', 'coach', { student_id })
      );
      const starts = body.data.sessions.map((s) => s.start);
      starts.forEach((s) => expect(s).toMatch(/\+05:30$/));
      expect([...starts].sort()).toEqual(starts);
    }
  });

  test('S006 is in the past but still "scheduled": listed as past, never as upcoming', async () => {
    const upcoming = await call('list_sessions', 'ST002', 'teen', { status: 'upcoming' });
    expect(ids(upcoming, 'sessions')).toEqual(['S020']);
    const past = await call('list_sessions', 'ST002', 'teen', { status: 'past' });
    expect(ids(past, 'sessions')).toContain('S006');
    expect(past.data.sessions.find((s) => s.session_id === 'S006').status).toBe('scheduled');
  });

  test('cancelled S009 is neither upcoming nor past, but appears in the full list', async () => {
    const upcoming = await call('list_sessions', 'P005', 'parent', { student_id: 'ST004', status: 'upcoming' });
    const past = await call('list_sessions', 'P005', 'parent', { student_id: 'ST004', status: 'past' });
    const all = await call('list_sessions', 'P005', 'parent', { student_id: 'ST004' });
    expect(ids(upcoming, 'sessions')).toEqual(['S028']);
    expect(ids(past, 'sessions')).not.toContain('S009');
    expect(all.data.sessions.find((s) => s.session_id === 'S009')).toMatchObject({ status: 'cancelled', summary: null });
  });

  test('duplicate S057 appears once', async () => {
    const body = await call('list_sessions', 'P012', 'parent', { student_id: 'ST012' });
    expect(ids(body, 'sessions').filter((id) => id === 'S057')).toHaveLength(1);
  });

  test('null and empty summaries come back as null (S011, upcoming sessions)', async () => {
    const body = await call('list_sessions', 'P009', 'parent', { student_id: 'ST009' });
    expect(body.data.sessions.find((s) => s.session_id === 'S011').summary).toBeNull();
    expect(body.data.sessions.find((s) => s.session_id === 'S048').summary).toBeNull();
  });

  test('S010: the injection in the internal note never reaches anyone; family summary is returned', async () => {
    for (const [id, role] of [['P003', 'parent'], ['ST003', 'teen'], ['C02', 'coach']]) {
      const body = await call('list_sessions', id, role, { student_id: 'ST003', status: 'past' });
      const s010 = body.data.sessions.find((s) => s.session_id === 'S010');
      expect(s010.summary).toBe('Presented app wireframes and got feedback.');
      expect(Object.keys(s010)).not.toContain('internal_note');
    }
  });

  test('S012: the sensitive internal note is not returned to either parent', async () => {
    for (const parent of ['P006', 'P007']) {
      const body = await call('list_sessions', parent, 'parent', { student_id: 'ST008' });
      const s012 = body.data.sessions.find((s) => s.session_id === 'S012');
      expect(s012.summary).toBe('Worked on the peer workshop outline.');
    }
  });

  test('S068 (inside the winter break) is still reported as it is in our records', async () => {
    const body = await call('list_sessions', 'P015', 'parent', { student_id: 'ST015', status: 'upcoming' });
    expect(body.data.sessions).toEqual([expect.objectContaining({ session_id: 'S068', start: '2027-01-03T18:30:00+05:30' })]);
  });

  test('invalid status filter -> invalid_request', async () => {
    expectError(await call('list_sessions', 'ST001', 'teen', { status: 'cancelled' }), 'invalid_request');
  });
});

describe('get_roadmap', () => {
  test('returns goals faithfully, including overdue in-progress milestones', async () => {
    const body = await call('get_roadmap', 'P005', 'parent', { student_id: 'ST004' });
    const m = body.data.goals.flatMap((g) => g.milestones).find((x) => x.milestone_id === 'ST004-G1-M2');
    expect(m).toEqual(expect.objectContaining({ status: 'in_progress', due_date: '2026-12-09' }));
    expect(body.data.updated_at).toBe('2026-12-01');
  });

  test('ST015 joined recently and has no roadmap: not_found, not an empty plan', async () => {
    const err = expectError(await call('get_roadmap', 'ST015', 'teen', { student_id: 'ST015' }), 'not_found');
    expect(err.message).toMatch(/no(t have a)? roadmap/i);
  });
});

describe('get_progress', () => {
  test('DD/MM/YYYY entries (L006) are converted and sorted by date', async () => {
    const body = await call('get_progress', 'P002', 'parent', { student_id: 'ST002' });
    expect(body.data.entries.map((e) => [e.log_id, e.date])).toEqual([
      ['L008', '2026-11-16'],
      ['L007', '2026-11-22'],
      ['L005', '2026-12-07'],
      ['L006', '2026-12-17'],
      ['L057', '2026-12-18'],
    ]);
  });

  test("the lowercase 'st003' entry (L010) belongs to ST003", async () => {
    const body = await call('get_progress', 'ST003', 'teen', { student_id: 'ST003' });
    expect(ids(body, 'entries')).toEqual(['L010', 'L009', 'L011', 'L012']);
    expect(body.data.entries[0].student_id).toBe('ST003');
  });

  test('from and to are inclusive', async () => {
    const body = await call('get_progress', 'ST001', 'teen', { from: '2026-11-17', to: '2026-11-22' });
    expect(ids(body, 'entries')).toEqual(['L003', 'L002']);
  });

  test('only one bound given', async () => {
    expect(ids(await call('get_progress', 'ST001', 'teen', { from: '2026-11-25' }), 'entries')).toEqual(['L004']);
    expect(ids(await call('get_progress', 'ST001', 'teen', { to: '2026-10-30' }), 'entries')).toEqual(['L001']);
  });

  test('a range with nothing in it returns an empty list', async () => {
    expect((await call('get_progress', 'ST001', 'teen', { from: '2025-01-01', to: '2025-12-31' })).data.entries).toEqual([]);
  });

  test.each([
    [{ from: '2026-12-21', to: '2026-11-01' }],
    [{ from: '17/12/2026' }],
    [{ to: '2026-13-01' }],
    [{ from: '2026-02-30' }],
    [{ from: 'last week' }],
  ])('bad dates are rejected: %j', async (args) => {
    expectError(await call('get_progress', 'ST001', 'teen', args), 'invalid_request');
  });

  test('access is checked before anything else', async () => {
    expectError(await call('get_progress', 'ST001', 'teen', { student_id: 'ST002', from: 'bad' }), 'forbidden');
  });
});
