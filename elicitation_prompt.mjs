// elicitation_prompt.mjs - detect input_required and ask the human.
import { createInterface } from "node:readline";
import process from "node:process";

export function isInputRequired(message) {
  if (!message || typeof message !== "object") return false;
  if (message.method === "elicitation/create" || message.method === "sampling/createMessage") {
    return true;
  }
  const result = message.result;
  return Boolean(result && (result.input_required || result.inputRequired ||
    result.stop_reason === "input_required"));
}

export function describeInput(message) {
  if (!isInputRequired(message)) return null;
  if (message.method === "elicitation/create") {
    return {
      kind: "elicitation",
      prompt: (message.params && message.params.message) || "The server needs input",
      schema: (message.params && message.params.requestedSchema) || null,
      original: null,
    };
  }
  const required = (message.result && (message.result.input_required ||
    message.result.inputRequired)) || {};
  return {
    kind: "tool-input",
    prompt: required.prompt || required.message || "The tool needs input before it can continue",
    schema: required.schema || required.requestedSchema || null,
    original: null,
  };
}

export async function promptOnTty(question) {
  let input = process.stdin;
  try {
    const { createReadStream } = await import("node:fs");
    input = createReadStream("/dev/tty");
  } catch {
    /* fall back to stdin */
  }
  const rl = createInterface({ input, output: process.stderr, terminal: true });
  const answer = await new Promise((resolve) => rl.question(question + " ", resolve));
  rl.close();
  const text = String(answer).trim();
  return text
    ? { action: "accept", content: { answer: text }, message: "" }
    : { action: "decline", content: {}, message: "Empty answer - declined by the user." };
}

export async function resolveInputAnswer(outcome, mode) {
  if (mode === "accept") {
    return { action: "accept", content: {}, message: "" };
  }
  if (mode === "decline") {
    return { action: "decline", content: {},
             message: "Declined automatically (--on-input decline)." };
  }
  return promptOnTty(outcome.prompt || "Input required:");
}
