'use strict';

const { call, reset, expectError } = require('./helpers');

beforeEach(reset);

const search = async (query, caller = ['ST001', 'teen']) =>
  (await call('search_faqs', caller[0], caller[1], { query })).data.results.map((r) => r.faq_id);

describe('search_faqs', () => {
  test.each([
    ['how long is a mentor session', 'F004'],
    ['How do I reschedule a session?', 'F017'],
    ['can I move my session to another day', 'F017'],
    ['what is the refund policy', 'F018'],
    ['can I get my money back', 'F018'],
    ['is there a winter break', 'F016'],
    ['are there sessions during the holidays', 'F016'],
    ['what happens if my son misses a session', 'F005'],
    ['is there a sibling discount', 'F015'],
    ['whatsapp support hours', 'F022'],
    ['What is Alcovia?', 'F001'],
    ['how many times can I reschedule in a month', 'F017'],
    ['How often will I get a progress report?', 'F007'],
    ['Will you help with college applications?', 'F024'],
  ])('"%s" -> %s first', async (query, expected) => {
    expect((await search(query))[0]).toBe(expected);
  });

  test('outdated duplicates (F002 reschedule, F003 refund) are never returned', async () => {
    for (const q of ['reschedule a session', 'reschedule notice 24 hours', 'refund policy', 'full refund 30 days']) {
      const ids = await search(q);
      expect(ids).not.toContain('F002');
      expect(ids).not.toContain('F003');
    }
  });

  test('current reschedule policy says 12 hours and 3 per month', async () => {
    const body = await call('search_faqs', 'P001', 'parent', { query: 'reschedule' });
    expect(body.data.results[0].answer).toMatch(/12 hours.*3 sessions/);
  });

  test('no match returns an empty list, not a nearest guess', async () => {
    expect(await search('what is the weather in Mumbai')).toEqual([]);
    expect(await search('who won the cricket match')).toEqual([]);
    expect(await search('what is the')).toEqual([]);
  });

  test('result shape', async () => {
    const body = await call('search_faqs', 'ST001', 'teen', { query: 'winter break' });
    expect(Object.keys(body.data.results[0]).sort()).toEqual(['answer', 'faq_id', 'question', 'updated_at']);
  });

  test('empty or missing query -> invalid_request', async () => {
    expectError(await call('search_faqs', 'ST001', 'teen', { query: '   ' }), 'invalid_request');
    expectError(await call('search_faqs', 'ST001', 'teen', {}), 'invalid_request');
  });
});
