'use strict';

// Validates tool args against the same JSON schema that GET /tools publishes,
// so the schema a model reads and the rules we enforce cannot drift apart.
// Supports the subset we use: string properties with enum / minLength / maxLength, and required.
// Unknown keys are dropped (e.g. an injected args.caller_id has no effect).

const { ToolError } = require('./errors');

function validateArgs(schema, args) {
  if (args === undefined || args === null) args = {};
  if (typeof args !== 'object' || Array.isArray(args)) {
    throw new ToolError('invalid_request', 'args must be a JSON object.');
  }
  const out = {};
  for (const [key, rule] of Object.entries(schema.properties || {})) {
    let value = args[key];
    if (value === undefined || value === null) {
      if ((schema.required || []).includes(key)) {
        throw new ToolError('invalid_request', `Missing required argument "${key}".`);
      }
      continue;
    }
    if (rule.type === 'string') {
      if (typeof value !== 'string') {
        throw new ToolError('invalid_request', `Argument "${key}" must be a string.`);
      }
      value = value.trim();
      if (value === '' && (schema.required || []).includes(key)) {
        throw new ToolError('invalid_request', `Argument "${key}" must not be empty.`);
      }
      if (value === '') continue; // empty optional string = not given
      if (rule.minLength && value.length < rule.minLength) {
        throw new ToolError('invalid_request', `Argument "${key}" must be at least ${rule.minLength} characters.`);
      }
      if (rule.maxLength && value.length > rule.maxLength) {
        throw new ToolError('invalid_request', `Argument "${key}" must be at most ${rule.maxLength} characters.`);
      }
      if (rule.enum && !rule.enum.includes(value)) {
        throw new ToolError('invalid_request', `Argument "${key}" must be one of: ${rule.enum.join(', ')}.`);
      }
    }
    out[key] = value;
  }
  return out;
}

module.exports = { validateArgs };
