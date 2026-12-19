// Preserve the existing data clients' Response contract without an HTTP listener.
export function desktopFetch(invoke, fallback, location, session) {
  return async (input, options = {}) => {
    if (typeof input !== "string") return fallback(input, options);
    const url = new URL(input, location.href);
    if (url.protocol !== location.protocol || url.host !== location.host ||
        !/^\/(api\/|auth\/session$|study\/library\/|desktop\/seen$)/.test(url.pathname)) {
      return fallback(input, options);
    }
    const headers = new Headers(options.headers);
    options.signal?.throwIfAborted();
    const result = await invoke("request", {request: {
      path: url.pathname + url.search,
      method: options.method || "GET",
      body: options.body ? JSON.parse(options.body) : {},
      session: headers.get("X-Focus-Session") ?? session() ?? null,
      range: headers.get("Range"),
      prefer: headers.get("Prefer"),
    }});
    options.signal?.throwIfAborted();
    const responseHeaders = new Headers({"Content-Type":"application/json"});
    if (result.range) responseHeaders.set("Content-Range", result.range);
    if (result.body?.retryAfter) responseHeaders.set("Retry-After", result.body.retryAfter);
    return new Response(result.status === 204 ? null : JSON.stringify(result.body),
      {status:result.status, headers:responseHeaders});
  };
}
