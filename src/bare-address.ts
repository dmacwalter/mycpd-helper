export const MCP_PATH = "/mcp";

/** A connector added without /mcp talks to "/", the setup page. It signs in
 * fine and then fails with a 502 that explains nothing (Dec 2026). Send its
 * messages to /mcp instead. A browser opening the page is left alone. */
export function toMcpPath(request: Request): Request {
  const url = new URL(request.url);
  const connector = request.method === "POST"
    || (request.method === "GET" && /text\/event-stream/.test(request.headers.get("Accept") ?? ""));
  if (url.pathname !== "/" || !connector) return request;
  url.pathname = MCP_PATH;
  return new Request(url, request);
}
