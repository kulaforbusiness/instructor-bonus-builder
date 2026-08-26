// Live data path: an ExecuteQuery backed by the Kula Intelligence MCP endpoint.
//
// EXPERIMENTAL wiring — the exact execute_query envelope depends on your MCP
// deployment. This issues a JSON-RPC 2.0 `tools/call` for `execute_query` with a
// bearer token and parses common result shapes. Adjust to your transport.

import type { ExecuteQuery } from "@bonus-builder/adapters";

export interface McpConfig {
  /** e.g. https://intel.kula.digital/mcp  (or a delegate /connect/<token>/mcp) */
  endpoint: string;
  /** JWT bearer token (org_id + scope are encoded in it). */
  token: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * POST a JSON-RPC tools/call and return the parsed JSON, retrying on rate-limit /
 * transient errors with exponential backoff + jitter (honouring Retry-After).
 * Paging a busy studio fires many calls, so a 429 is expected under load.
 */
async function callTool(config: McpConfig, id: number, name: string, args: Record<string, unknown>): Promise<unknown> {
  const body = JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
  const MAX_RETRIES = 7;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(config.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // kula-intelligence's streamable HTTP handler (official MCP go-sdk)
        // rejects any POST whose Accept lacks EITHER media type with
        // HTTP 400 "Accept must contain both ...". The server still answers
        // a single JSON body (JSONResponse mode) — the SSE type here only
        // declares protocol support.
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${config.token}`,
      },
      body,
    });
    if ((res.status === 429 || res.status === 503) && attempt < MAX_RETRIES) {
      const retryAfter = Number(res.headers.get("retry-after"));
      await sleep((retryAfter > 0 ? retryAfter * 1000 : Math.min(10000, 500 * 2 ** attempt)) + Math.random() * 400);
      continue;
    }
    if (!res.ok) throw new Error(`MCP HTTP ${res.status}: ${await res.text().catch(() => "")}`);
    const json = await res.json();
    if (json.error) throw new Error(`MCP error: ${json.error.message ?? JSON.stringify(json.error)}`);
    if (json.result?.isError) throw new Error(`${name} failed: ${firstText(json) ?? "unknown error"}`);
    return json;
  }
}

export function createMcpExecuteQuery(config: McpConfig): ExecuteQuery {
  let id = 0;
  // kula-intelligence's execute_query expects the SQL under `sql`; `max_rows`
  // lifts the default 500-row cap (server maximum 10000).
  return async (sql: string, maxRows?: number) =>
    extractRows(await callTool(config, ++id, "execute_query", maxRows ? { sql, max_rows: maxRows } : { sql }));
}

/** Call any MCP tool and get its parsed result object (content text → JSON). */
export type McpToolCaller = (name: string, args: Record<string, unknown>) => Promise<unknown>;

export function createMcpToolCaller(config: McpConfig): McpToolCaller {
  let id = 0;
  return async (name, args) => {
    const json = await callTool(config, ++id, name, args);
    const txt = firstText(json);
    if (txt) {
      try {
        return JSON.parse(txt);
      } catch {
        return txt;
      }
    }
    return (json as { result?: { structuredContent?: unknown } }).result?.structuredContent ?? (json as { result?: unknown }).result;
  };
}

/** The first text content part of a tool result, if any. */
function firstText(json: unknown): string | undefined {
  const content = (json as { result?: { content?: Array<{ type?: string; text?: string }> } }).result?.content;
  if (Array.isArray(content)) {
    for (const part of content) if (part?.type === "text" && typeof part.text === "string") return part.text;
  }
  return undefined;
}

/** Pull a rows array out of the common MCP result envelopes. */
function extractRows(json: unknown): Record<string, unknown>[] {
  const result = (json as { result?: unknown }).result;
  if (!result) return [];

  // Structured content { rows: [...] } or { result: { rows } }
  const structured = (result as { structuredContent?: { rows?: unknown[] }; rows?: unknown[] });
  if (Array.isArray(structured.rows)) return structured.rows as Record<string, unknown>[];
  if (Array.isArray(structured.structuredContent?.rows)) {
    return structured.structuredContent!.rows as Record<string, unknown>[];
  }

  // Content array of text parts holding JSON
  const content = (result as { content?: Array<{ type?: string; text?: string }> }).content;
  if (Array.isArray(content)) {
    for (const part of content) {
      if (part?.type === "text" && typeof part.text === "string") {
        try {
          const rows = normaliseRows(JSON.parse(part.text));
          if (rows) return rows;
        } catch {
          /* not JSON — skip */
        }
      }
    }
  }
  return [];
}

/** Coerce the many shapes a SQL tool might use into row objects. */
function normaliseRows(parsed: unknown): Record<string, unknown>[] | null {
  if (Array.isArray(parsed)) return parsed as Record<string, unknown>[];
  if (parsed && typeof parsed === "object") {
    const o = parsed as Record<string, unknown>;
    for (const key of ["rows", "data", "records", "result"]) {
      const v = o[key];
      if (Array.isArray(v)) {
        // { columns: [...], rows: [[...]] } → zip arrays into objects
        if (Array.isArray(o.columns) && v.length > 0 && Array.isArray(v[0])) {
          const cols = o.columns as string[];
          return (v as unknown[][]).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])));
        }
        return v as Record<string, unknown>[];
      }
    }
  }
  return null;
}
