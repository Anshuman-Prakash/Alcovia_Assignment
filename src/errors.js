'use strict';

// The only error codes the contract allows, with the HTTP status we send for each.
const HTTP_STATUS = {
  invalid_request: 400,
  forbidden: 403,
  not_found: 404,
  needs_clarification: 422,
};

class ToolError extends Error {
  constructor(code, message) {
    super(message);
    if (!HTTP_STATUS[code]) throw new Error(`Unknown error code: ${code}`);
    this.code = code;
  }

  get httpStatus() {
    return HTTP_STATUS[this.code];
  }
}

module.exports = { ToolError, HTTP_STATUS };
