// protocol_map.mjs - version translation for the MCP bridge.
// Pure functions only: the proxy wiring lives in mcpbridge_baran.mjs.
import { describeInput } from "./elicitation_prompt.mjs";

export const MODERN = "2026-07-28";
export const LEGACY = "2025-06-18";
export const KNOWN = ["2024-11-05", "2025-03-26", LEGACY, MODERN];

export function normalizeVersion(value, fallback = LEGACY) {
  if (!value) return fallback;
  const text = String(value).trim();
  return KNOWN.includes(text) ? text : fallback;
}

export function translateHeaders(headers, target) {
  const out = { ...(headers || {}) };
  for (const key of Object.keys(out)) {
    if (key.toLowerCase() === "mcp-protocol-version") delete out[key];
  }
  out["MCP-Protocol-Version"] = normalizeVersion(target, MODERN);
  return out;
}

export function mapStatus(status, method) {
  // A modern server answers an SSE probe (GET) with 405, an older one with 404.
  if (Number(status) === 404 && String(method).toUpperCase() === "GET") return 405;
  return status;
}

export function createTranslator({ clientVersion = null, serverVersion = null } = {}) {
  const state = {
    clientVersion,
    serverVersion,
    contexts: new Map(), // server request id -> pending input context
    replays: new Map(),  // replay id -> original client id
    calls: new Map(),    // client tool-call id -> the original message
  };

  function outbound(message) {
    const copy = structuredClone(message);
    if (copy.method === "initialize" && copy.params) {
      if (copy.params.protocolVersion) state.clientVersion = copy.params.protocolVersion;
      copy.params.protocolVersion = state.serverVersion || MODERN;
    }
    if (copy.method === "tools/call") {
      state.calls.set(copy.id, structuredClone(copy));
    }
    return copy;
  }

  function inbound(message) {
    const copy = structuredClone(message);
    if (copy.result && copy.result.protocolVersion) {
      state.serverVersion = copy.result.protocolVersion;
      copy.result.protocolVersion = state.clientVersion || LEGACY;
      return { action: "forward", message: copy };
    }
    if (state.replays.has(copy.id)) {
      copy.id = state.replays.get(copy.id);
      state.replays.delete(message.id);
    }
    const described = describeInput(copy);
    if (described) {
      state.contexts.set(copy.id, {
        kind: described.kind,
        originalId: copy.id,
        original: state.calls.get(copy.id) || described.original || null,
      });
      return { action: "needs-input", id: copy.id, prompt: described.prompt,
               schema: described.schema, kind: described.kind };
    }
    return { action: "forward", message: copy };
  }

  function resolveInput(serverId, action, content, message) {
    const context = state.contexts.get(serverId);
    if (!context) {
      return { toServer: null,
               toClient: { jsonrpc: "2.0", id: serverId,
                           result: { content: [{ type: "text",
                                                text: "No pending request for this id." }],
                                     isError: true } } };
    }
    state.contexts.delete(serverId);

    if (context.kind === "elicitation") {
      const toServer = { jsonrpc: "2.0", id: serverId,
                         result: { action, content: content || {} } };
      if (action !== "accept") {
        return { toServer,
                 toClient: { jsonrpc: "2.0", id: context.originalId,
                             result: { content: [{ type: "text",
                                                   text: message || "The user declined the input." }],
                                       isError: true } } };
      }
      return { toServer, toClient: null };
    }

    if (action !== "accept") {
      return { toServer: null,
               toClient: { jsonrpc: "2.0", id: context.originalId,
                           result: { content: [{ type: "text",
                                                 text: message || "The user declined the input." }],
                                     isError: true } } };
    }
    if (!context.original) {
      return { toServer: null,
               toClient: { jsonrpc: "2.0", id: context.originalId,
                           result: { content: [{ type: "text", text: "Cannot replay: call not found." }],
                                     isError: true } } };
    }
    const replay = structuredClone(context.original);
    replay.id = String(context.originalId) + "-bridge";
    replay.params = { ...(replay.params || {}) };
    replay.params.arguments = { ...(replay.params.arguments || {}), ...(content || {}) };
    state.replays.set(replay.id, context.originalId);
    return { toServer: replay, toClient: null };
  }

  return { state, outbound, inbound, resolveInput };
}
