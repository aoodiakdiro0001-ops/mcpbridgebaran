#!/usr/bin/env node
// mcpbridge_baran.mjs - local MCP protocol/version bridge with user approvals.
//
//   node mcpbridge_baran.mjs --stdio -- <server command...>
//   node mcpbridge_baran.mjs --http --target http://127.0.0.1:3000/mcp --port 8899
//
// Options: --server-version 2026-07-28 · --on-input prompt|accept|decline
//          --trace trace.jsonl
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { appendFileSync } from "node:fs";
import process from "node:process";
import { createTranslator, mapStatus, translateHeaders, MODERN } from "./protocol_map.mjs";
import { resolveInputAnswer } from "./elicitation_prompt.mjs";

const argv = [...process.argv.slice(2)];

function takeFlag(name, fallback = null) {
  const index = argv.indexOf(name);
  if (index === -1) return fallback;
  const value = argv[index + 1];
  argv.splice(index, 2);
  return value;
}

const tracePath = takeFlag("--trace");
const onInput = takeFlag("--on-input", "prompt");
const serverVersion = takeFlag("--server-version");
const target = takeFlag("--target");
const port = Number(takeFlag("--port", "8899"));
const httpMode = argv.includes("--http");
const separator = argv.indexOf("--");
const command = separator >= 0 ? argv.slice(separator + 1) : [];
const translator = createTranslator({ serverVersion });

function trace(kind, detail) {
  if (!tracePath) return;
  appendFileSync(tracePath, JSON.stringify({
    ts: new Date().toISOString(), kind, detail: String(detail ?? "").slice(0, 200),
  }) + "\n");
}

function runStdio() {
  if (!command.length) {
    console.error("usage: mcpbridge_baran.mjs --stdio -- <server command...>");
    process.exit(2);
  }
  const child = spawn(command[0], command.slice(1), {
    stdio: ["pipe", "pipe", "inherit"],
  });
  child.on("error", (error) => {
    console.error("cannot start the server:", error.message);
    process.exit(2);
  });

  const client = createInterface({ input: process.stdin });
  const server = createInterface({ input: child.stdout });
  let chain = Promise.resolve();
  const enqueue = (task) => {
    chain = chain.then(task).catch((error) => trace("error", error && error.message));
  };

  const sendToServer = (message) => child.stdin.write(JSON.stringify(message) + "\n");
  const sendToClient = (message) => process.stdout.write(JSON.stringify(message) + "\n");

  async function handle(line, direction) {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      (direction === "outbound" ? child.stdin : process.stdout).write(line + "\n");
      return;
    }
    if (direction === "outbound") {
      const translated = translator.outbound(message);
      trace("outbound", translated.method || translated.id);
      sendToServer(translated);
      return;
    }
    const outcome = translator.inbound(message);
    if (outcome.action === "forward") {
      trace("inbound", outcome.message.method || outcome.message.id);
      sendToClient(outcome.message);
      return;
    }
    trace("needs-input", outcome.prompt);
    const answer = await resolveInputAnswer(outcome, onInput);
    const { toServer, toClient } = translator.resolveInput(
      outcome.id, answer.action, answer.content, answer.message);
    if (toServer) {
      trace("input-answer", answer.action);
      sendToServer(toServer);
    }
    if (toClient) sendToClient(toClient);
  }

  client.on("line", (line) => enqueue(() => handle(line, "outbound")));
  server.on("line", (line) => enqueue(() => handle(line, "inbound")));
  child.on("exit", (code) => {
    trace("server-exit", code);
    setTimeout(() => process.exit(code ?? 0), 50);
  });
}

function runHttp() {
  if (!target) {
    console.error("usage: --http --target http://host:port/mcp [--port 8899]");
    process.exit(2);
  }
  const server = createServer(async (request, response) => {
    const method = request.method || "GET";
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const headers = translateHeaders(request.headers,
                                     translator.state.serverVersion || MODERN);
    for (const key of ["host", "connection", "content-length", "transfer-encoding"]) {
      delete headers[key];
    }
    try {
      const upstream = await fetch(target, {
        method, headers,
        body: method === "GET" || method === "HEAD" ? undefined : body,
      });
      const status = mapStatus(upstream.status, method);
      trace("http", method + " " + upstream.status + " -> " + status);
      response.writeHead(status, {
        "content-type": upstream.headers.get("content-type") || "application/json",
      });
      response.end(Buffer.from(await upstream.arrayBuffer()));
    } catch (error) {
      response.writeHead(502, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: String(error.message || error) }));
    }
  });
  server.listen(port, "127.0.0.1", () => {
    console.error(`MCP bridge on http://127.0.0.1:${port} -> ${target}`);
  });
}

if (httpMode) runHttp();
else runStdio();
