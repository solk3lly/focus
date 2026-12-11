import {timingSafeEqual} from "node:crypto";
import {InputError} from "./validation.mjs";

const basePolicyDirectives = [
  "default-src 'self'", "style-src 'self' 'unsafe-inline'", "script-src 'self'",
  "img-src 'self' data:", "frame-ancestors 'none'", "object-src 'none'",
  "base-uri 'none'", "form-action 'self'",
];
const contentPolicy = basePolicyDirectives.join("; ");

export function buildContentPolicy(connectOrigin = "") {
  const clean = String(connectOrigin ?? "").trim();
  if (!clean) return contentPolicy;
  try {
    const parsed = new URL(clean);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.origin !== clean) return contentPolicy;
    return [...basePolicyDirectives, `connect-src 'self' ${parsed.origin}`].join("; ");
  } catch {
    return contentPolicy;
  }
}

export function send(response, status, type, body, policy = contentPolicy) {
  response.writeHead(status, {
    "Content-Type": type, "Content-Security-Policy": policy, "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
  });
  response.end(body);
}

export const json = (response, status, body) => send(response, status, "application/json; charset=utf-8", JSON.stringify(body));

async function readBytes(request, max) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({destroyOnReturn: false})) {
    size += chunk.length;
    if (size > max) throw new InputError("Request payload is too large.", 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function objectFrom(bytes) {
  try {
    const body = JSON.parse(bytes.toString("utf8"));
    const isObject = body && typeof body === "object";
    if (!isObject || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new InputError("Invalid JSON payload.");
  }
}

export async function payload(request, max = 32768) {
  if (request.headers["content-type"]?.split(";")[0] !== "application/json") {
    throw new InputError("Content-Type must be application/json.", 415);
  }
  return objectFrom(await readBytes(request, max));
}

export function requestPath(request) {
  const host = request.headers.host ?? "";
  if (!/^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(host)) throw new InputError("Unsupported host.", 403);
  return new URL(request.url, `http://${host}`).pathname;
}

export function hasToken(request, expected) {
  if (!expected) return false;
  const supplied = Buffer.from(request.headers.authorization ?? "");
  const wanted = Buffer.from(`Bearer ${expected}`);
  return supplied.length === wanted.length && timingSafeEqual(supplied, wanted);
}
