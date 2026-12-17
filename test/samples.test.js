'use strict';

// Every example in data/sample_calls.json must match exactly, each from a clean state.
const { request, app, reset } = require('./helpers');
const samples = require('../data/sample_calls.json');

describe('sample_calls.json', () => {
  beforeEach(reset);

  test.each(samples.map((s) => [s.tool, s]))('%s', async (_tool, sample) => {
    const res = await request(app).post(`/tools/${sample.tool}`).send(sample.request);
    expect(res.body).toEqual(sample.response);
    expect(res.status).toBe(200);
  });
});
