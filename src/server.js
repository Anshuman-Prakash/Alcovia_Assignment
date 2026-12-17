'use strict';

const express = require('express');
const { ToolError } = require('./errors');
const { resolveCaller } = require('./access');
const { validateArgs } = require('./validate');
const store = require('./store');
const { tools, byName } = require('./tools');

const IDENTITY_NOTE =
  'Every call is POST /tools/<name> with body {"caller_id", "role", "args"}. caller_id and role identify the ' +
  'logged-in user and are set by the app, not by you; access is decided from them alone. ' +
  'Errors: forbidden = the user may not see or do this (do not try other ids to get around it); ' +
  'not_found = the thing does not exist; invalid_request = fix the arguments or tell the user which rule failed; ' +
  'needs_clarification = ask the user the question in the message, then call again.';

const ok = (res, data) => res.status(200).json({ ok: true, data });
const fail = (res, err) => res.status(err.httpStatus).json({ ok: false, error: { code: err.code, message: err.message } });

function createApp() {
  store.getState(); // load data at start-up so a broken data file fails fast
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  app.get('/tools', (req, res) => {
    res.json({
      usage: IDENTITY_NOTE,
      tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema })),
    });
  });

  app.post('/reset', (req, res) => {
    store.reset();
    ok(res, { reset: true });
  });

  app.post('/tools/:name', (req, res) => {
    try {
      const tool = byName.get(req.params.name);
      if (!tool) throw new ToolError('not_found', `Unknown tool "${req.params.name}". See GET /tools.`);
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
      const caller = resolveCaller(body.caller_id, body.role);
      const args = validateArgs(tool.input_schema, body.args);
      ok(res, tool.handler({ caller }, args));
    } catch (err) {
      if (err instanceof ToolError) return fail(res, err);
      console.error(err);
      fail(res, new ToolError('invalid_request', 'The request could not be processed.'));
    }
  });

  // Malformed JSON and other errors from express itself.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    fail(res, new ToolError('invalid_request', 'The request body must be valid JSON.'));
  });

  return app;
}

const app = createApp();

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`Alcovia tool server listening on http://localhost:${port}`));
}

module.exports = app;
