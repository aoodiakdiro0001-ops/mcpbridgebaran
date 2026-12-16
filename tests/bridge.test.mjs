// Tests for MCPBridgeBaran - pure protocol/elicitation logic.
import assert from "node:assert/strict";
import test from "node:test";
import {
  createTranslator, mapStatus, normalizeVersion, translateHeaders,
} from "../protocol_map.mjs";
import { describeInput, isInputRequired } from "../elicitation_prompt.mjs";

test("normalizeVersion keeps known versions and falls back", () => {
  assert.equal(normalizeVersion("2025-06-18"), "2025-06-18");
  assert.equal(normalizeVersion("2026-07-28"), "2026-07-28");
  assert.equal(normalizeVersion("bogus"), "2025-06-18");
  assert.equal(normalizeVersion(null), "2025-06-18");
});

test("translateHeaders replaces the protocol version", () => {
  const headers = translateHeaders(
    { "mcp-protocol-version": "2025-03-26", "content-type": "application/json" },
    "2026-07-28");
  assert.equal(headers["MCP-Protocol-Version"], "2026-07-28");
  assert.equal(headers["mcp-protocol-version"], undefined);
  assert.equal(headers["content-type"], "application/json");
});

test("mapStatus turns a 404 SSE probe into 405", () => {
  assert.equal(mapStatus(404, "GET"), 405);
  assert.equal(mapStatus(404, "POST"), 404);
  assert.equal(mapStatus(200, "GET"), 200);
});

test("initialize is rewritten outbound and inbound", () => {
  const translator = createTranslator({ serverVersion: "2026-07-28" });
  const out = translator.outbound({
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: "2025-06-18" },
  });
  assert.equal(out.params.protocolVersion, "2026-07-28");
  assert.equal(translator.state.clientVersion, "2025-06-18");

  const inbound = translator.inbound({
    jsonrpc: "2.0", id: 1, result: { protocolVersion: "2026-07-28", capabilities: {} },
  });
  assert.equal(inbound.action, "forward");
  assert.equal(inbound.message.result.protocolVersion, "2025-06-18");
});

test("initialize learns the server version when it is not given", () => {
  const translator = createTranslator();
  const out = translator.outbound({
    id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" },
  });
  assert.equal(out.params.protocolVersion, "2026-07-28");
  translator.inbound({ id: 1, result: { protocolVersion: "2026-07-28" } });
  assert.equal(translator.state.serverVersion, "2026-07-28");
});

test("isInputRequired detects both shapes", () => {
  assert.equal(isInputRequired({ method: "elicitation/create", params: {} }), true);
  assert.equal(isInputRequired({ id: 2, result: { input_required: { prompt: "key?" } } }), true);
  assert.equal(isInputRequired({ id: 3, result: { content: [] } }), false);
});

test("describeInput reads the prompt", () => {
  const described = describeInput({ id: 2, result: { input_required: { prompt: "API key?" } } });
  assert.equal(described.prompt, "API key?");
  assert.equal(described.kind, "tool-input");
});

test("elicitation accept goes to the server only", () => {
  const translator = createTranslator();
  const outcome = translator.inbound({
    jsonrpc: "2.0", id: "srv-1", method: "elicitation/create",
    params: { message: "name?" },
  });
  assert.equal(outcome.action, "needs-input");
  const { toServer, toClient } = translator.resolveInput("srv-1", "accept", { answer: "baran" }, "");
  assert.equal(toClient, null);
  assert.deepEqual(toServer.result, { action: "accept", content: { answer: "baran" } });
});

test("elicitation decline returns a valid CallToolResult", () => {
  const translator = createTranslator();
  translator.inbound({ id: "srv-1", method: "elicitation/create", params: { message: "name?" } });
  const { toServer, toClient } = translator.resolveInput("srv-1", "decline", {}, "declined");
  assert.ok(toServer);
  assert.equal(toClient.result.isError, true);
  assert.equal(toClient.result.content[0].type, "text");
});

test("tool input accept replays the call with merged arguments", () => {
  const translator = createTranslator();
  translator.outbound({
    jsonrpc: "2.0", id: 7, method: "tools/call",
    params: { name: "deploy", arguments: { env: "prod" } },
  });
  translator.inbound({ jsonrpc: "2.0", id: 7, result: { input_required: { prompt: "region?" } } });
  const { toServer, toClient } = translator.resolveInput(7, "accept", { region: "eu" }, "");
  assert.equal(toClient, null);
  assert.equal(toServer.params.arguments.region, "eu");
  assert.equal(toServer.params.arguments.env, "prod");
  assert.equal(toServer.id, "7-bridge");

  const final = translator.inbound({ jsonrpc: "2.0", id: "7-bridge", result: { content: [] } });
  assert.equal(final.action, "forward");
  assert.equal(final.message.id, 7);
});

test("tool input decline answers the client with an error result", () => {
  const translator = createTranslator();
  translator.outbound({ id: 9, method: "tools/call", params: { name: "x", arguments: {} } });
  translator.inbound({ id: 9, result: { input_required: {} } });
  const { toServer, toClient } = translator.resolveInput(9, "decline", {}, "no");
  assert.equal(toServer, null);
  assert.equal(toClient.id, 9);
  assert.equal(toClient.result.isError, true);
});

test("unknown id is answered with an error, not a crash", () => {
  const translator = createTranslator();
  const { toServer, toClient } = translator.resolveInput("missing", "accept", {}, "");
  assert.equal(toServer, null);
  assert.equal(toClient.result.isError, true);
});
