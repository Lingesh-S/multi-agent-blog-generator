// @vitest-environment node
import { afterEach, expect, test, vi } from "vitest";
import { stream } from "./stream";

afterEach(() => { vi.unstubAllGlobals(); });

function answer(parts: string[], status = 200) {
  const encoder = new TextEncoder();
  const bytes = parts.map((part) => encoder.encode(part));
  vi.stubGlobal("fetch", async () => new Response(new ReadableStream({
    start(controller) {
      bytes.forEach((part) => controller.enqueue(part));
      controller.close();
    },
  }), { status }));
}

const event = (data: object) => `data: ${JSON.stringify(data)}\n\n`;
const run = (onText = () => {}) => stream("/edit", {}, new AbortController().signal, onText);

test("joins events that arrive in pieces and skips pings", async () => {
  const done = event({ type: "done", text: "café" });
  answer([": ping\n\n", event({ type: "text", text: "ca" }) + done.slice(0, 12), done.slice(12)]);
  expect(await run()).toEqual({ type: "done", text: "café" });
});

test("reports errors sent as an event or as a normal response", async () => {
  answer([event({ type: "error", detail: "model is off" })]);
  await expect(run()).rejects.toThrow("model is off");
  answer(['{"detail":"Rate limit exceeded"}'], 429);
  await expect(run()).rejects.toThrow("Rate limit exceeded");
});

test("does not accept a stream that ends early", async () => {
  answer([event({ type: "text", text: "half" })]);
  await expect(run()).rejects.toThrow("connection");
});
