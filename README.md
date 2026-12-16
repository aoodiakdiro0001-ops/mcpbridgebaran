# MCPBridgeBaran - connect modern MCP servers to older clients

**A local bridge between MCP revisions: translate `MCP-Protocol-Version` and the `initialize` handshake, turn an SSE 404 into the 405 a client expects, and handle `input_required` / elicitation by asking you in the terminal and returning a valid result.**

```bash
node mcpbridge_baran.mjs --stdio -- npx -y some-mcp-server
node mcpbridge_baran.mjs --http --target http://127.0.0.1:3000/mcp --port 8899
node mcpbridge_baran.mjs --stdio -- --server-version 2026-07-28 -- npx -y server
node mcpbridge_baran.mjs --stdio -- --on-input decline -- npx -y server
node mcpbridge_baran.mjs --stdio -- --trace trace.jsonl -- npx -y server
```

Node.js 18+ standard library only (`http`, `child_process`, `readline`, `fetch`). No dependencies.

## The problem it solves

MCP revisions move faster than clients. A server on `2026-07-28` meets a client on `2025-06-18`: the `initialize` version is rejected, an SSE probe gets a 404 instead of a 405, and a tool that returns `input_required` simply fails because the old client has no idea how to ask the user. The bridge sits in the middle and translates, instead of asking you to downgrade the server.

## What it does

- **Version translation** - the client `initialize` is forwarded with the server's revision; the server's answer is rewritten back to the client's revision. It learns both versions from the handshake (or `--server-version`).
- **Header translation** - one `MCP-Protocol-Version` header in HTTP mode, no duplicates.
- **Status mapping** - an SSE probe (`GET`) answered with `404` becomes `405`, which is what older clients expect.
- **Input approvals** - `elicitation/create` requests and `input_required` tool results are detected. In `prompt` mode (the default) it asks on `/dev/tty` and sends the answer back. With `--on-input accept|decline` it answers without a terminal, for CI.
- **Valid results** - a declined input becomes a proper `CallToolResult` with `isError: true`; an accepted `input_required` replays the tool call with merged arguments and maps the replay id back to the client's original id.
- **`--trace`** - a JSONL of kinds and ids only: no payloads, no arguments, no secrets.

## Proof from this build

```
$ node --test tests/bridge.test.mjs
✔ normalizeVersion keeps known versions and falls back
✔ translateHeaders replaces the protocol version
✔ mapStatus turns a 404 SSE probe into 405
✔ initialize is rewritten outbound and inbound
✔ initialize learns the server version when it is not given
✔ isInputRequired detects both shapes
✔ describeInput reads the prompt
✔ elicitation accept goes to the server only
✔ elicitation decline returns a valid CallToolResult
✔ tool input accept replays the call with merged arguments
✔ tool input decline answers the client with an error result
✔ unknown id is answered with an error, not a crash
ℹ tests 12 · pass 12 · fail 0
```

## What's in the ZIP

`mcpbridge_baran.mjs`, `protocol_map.mjs`, `elicitation_prompt.mjs`, the 12-test suite, README and MIT LICENSE.

## Requirements

Node.js 18+ (built on Node 26). No npm install.

## Honest scope

- It bridges the handshake, the version header, the SSE status and input approvals - not every MCP feature.
- Stdio is fully proxied; the HTTP mode forwards requests to one target.
- The prompt uses `/dev/tty`; in a container without a TTY use `--on-input`.
- A replay merges the answer into the tool arguments; a server that expects a different field name may still reject it.
- The trace is metadata only by design.

---

# العربية - MCPBridgeBaran

**جسر محلي بين إصدارات MCP: يترجم `MCP-Protocol-Version` ومصافحة `initialize`، ويحوّل 404 عند فحص SSE إلى 405 المتوقّع، ويتعامل مع `input_required` وelicitation بسؤالك في الطرفية ثم إعادة جواب صالح.**

- **ترجمة الإصدار:** يُمرَّر `initialize` من العميل بإصدار الخادم، ويُعاد جواب الخادم بإصدار العميل (يتعلّم الاثنين من المصافحة أو من `--server-version`).
- **الترويسات والحالة:** ترويسة إصدار واحدة بلا تكرار، و`404` على `GET` تتحول `405`.
- **موافقات الإدخال:** يكتشف طلبات `elicitation/create` ونتائج `input_required`، ويسأل على `/dev/tty` افتراضياً أو يجيب آلياً عبر `--on-input accept|decline` للـCI.
- **نتائج صالحة:** الرفض يصبح `CallToolResult` مع `isError: true`، والقبول يعيد استدعاء الأداة بالمعاملات المدمجة ويعيد ربط المعرّف بالعميل.
- **`--trace`:** سجل أنواع ومعرّفات فقط — بلا حمولات وبلا أسرار.
- **12/12 اختباراً ناجحاً** بأمر `node --test` · Node 18+ والمكتبات القياسية فقط · بلا اعتماديات.
- **النطاق بصدق:** يغطي المصافحة والإصدار وحالة SSE والموافقات وليس كل ميزات MCP؛ والربط stdio كامل والـHTTP يمرّر لهدف واحد؛ وإعادة الاستدعاء تدمج الجواب في المعاملات.

---

**Support:** bug fixes free for one year - 📧 baranavisat@gmail.com · ☎️ / WhatsApp +90 531 326 37 22 · wa.me/905313263722
BTC: bc1q8dhtdrndxsl70e97t8grydfe6pjue37zrhzf6c · USDT-TRC20: TLWdTjqqogkXNEXGiPWsGdjFP6ioycxeWW

**License:** MIT © 2026 Baran Avisat - free to use, modify and redistribute with the copyright notice kept.

**Tags:** mcp, protocol, bridge, compatibility, proxy, stdio, elicitation, ai-agents, nodejs, cli
