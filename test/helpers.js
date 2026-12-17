'use strict';

// Each test file gets its own action log in the OS temp dir, so tests never touch the real one.
const os = require('os');
const path = require('path');

process.env.ACTIONS_LOG_PATH = path.join(os.tmpdir(), `alcovia-test-${process.pid}-${Date.now()}.jsonl`);

const request = require('supertest');
const app = require('../src/server');

async function call(tool, caller_id, role, args = {}) {
  const res = await request(app).post(`/tools/${tool}`).send({ caller_id, role, args });
  return res.body;
}

const reset = () => request(app).post('/reset');

/** Assert a call failed with the given error code; returns the error for further checks. */
function expectError(body, code) {
  expect(body.ok).toBe(false);
  expect(body.error.code).toBe(code);
  expect(typeof body.error.message).toBe('string');
  return body.error;
}

module.exports = { app, request, call, reset, expectError };
