import { ApiError, errorDetail } from "./api";

export interface StreamEvent { type: string; [field: string]: unknown }

/** Read server-sent events from a response, wherever the network splits them */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>).getReader();
  let rest = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      const lines = (rest + value).split("\n");
      rest = lines.pop()!;
      for (const line of lines) {
        if (line.startsWith("data: ")) yield JSON.parse(line.slice(6)) as StreamEvent;
      }
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

const TEXT_DELAY = 80;

/**
 * Post a request and follow its events until "done".
 *
 * Text pieces are passed on as the full text so far, a few times a second, so
 * the page does not redraw for every word. `restart` clears that text.
 */
export async function stream(
  path: string,
  body: unknown,
  signal: AbortSignal,
  onText: (text: string) => void,
  onEvent: (event: StreamEvent, restart: () => void) => void = () => {},
): Promise<StreamEvent> {
  let text = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const restart = () => {
    text = "";
    onText(text);
  };
  try {
    const response = await fetch(`/api/v1${path}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
    }).catch((error: unknown) => {
      if (signal.aborted) throw error;
      throw new ApiError(0, "Could not reach the server. Check that it is running, then try again.");
    });
    if (!response.ok || !response.body) {
      throw new ApiError(response.status, errorDetail(await response.json().catch(() => null)));
    }
    for await (const event of readEvents(response.body)) {
      if (event.type === "text") {
        text += String(event.text);
        timer ??= setTimeout(() => {
          timer = undefined;
          if (!signal.aborted) onText(text);
        }, TEXT_DELAY);
      } else if (event.type === "error") throw new ApiError(502, String(event.detail));
      else if (event.type === "done") return event;
      else onEvent(event, restart);
    }
  } catch (error) {
    if (signal.aborted || error instanceof ApiError) throw error;
    throw new ApiError(0, "The connection to the server was lost. Please try again.");
  } finally {
    clearTimeout(timer);
  }
  throw new ApiError(0, "The connection to the server was lost. Please try again.");
}
