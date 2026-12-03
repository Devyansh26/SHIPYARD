/**
 * Formats a successful MCP tool response with structured JSON text.
 */
export function okJson(data) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
  };
}

/**
 * Wraps an MCP tool handler so Control API errors surface cleanly with `isError: true`.
 */
export function wrapTool(fn) {
  return async (args) => {
    try {
      return await fn(args);
    } catch (err) {
      return {
        isError: true,
        content: [{
          type: 'text',
          text: JSON.stringify({
            error: {
              code: err?.code ?? 'MCP_TOOL_ERROR',
              message: err?.message ?? String(err),
            },
          }, null, 2),
        }],
      };
    }
  };
}
