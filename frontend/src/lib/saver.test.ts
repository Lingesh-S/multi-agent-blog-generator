// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiError } from "./api";
import { Saver } from "./saver";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

test("saves once after typing stops, with the latest text", async () => {
  const save = vi.fn(async (_: string) => {});
  const saver = new Saver(save, () => {});
  saver.queue("a");
  await vi.advanceTimersByTimeAsync(500);
  saver.queue("ab");
  expect(saver.state).toBe("unsaved");
  await vi.advanceTimersByTimeAsync(800);

  expect(save.mock.calls).toEqual([["ab"]]);
  expect(saver.state).toBe("saved");
});

test("never runs two saves at once", async () => {
  let running = 0;
  const saved: string[] = [];
  const saver = new Saver(async (text: string) => {
    expect(++running).toBe(1);
    await new Promise((resolve) => { setTimeout(resolve, 3000); });
    running -= 1;
    saved.push(text);
  }, () => {});
  saver.queue("a");
  await vi.advanceTimersByTimeAsync(1000);
  saver.queue("ab");
  await vi.advanceTimersByTimeAsync(1000);
  saver.queue("abc");
  await vi.advanceTimersByTimeAsync(9000);

  expect(saved).toEqual(["a", "abc"]);
  expect(saver.state).toBe("saved");
});

test("retries a failed save with the newest text", async () => {
  const save = vi.fn(async (_: string) => {}).mockRejectedValueOnce(new Error("offline"));
  const saver = new Saver(save, () => {});
  saver.queue("a");
  await vi.advanceTimersByTimeAsync(800);
  expect(saver.state).toBe("failed");
  expect(saver.error).toBe("offline");
  await vi.advanceTimersByTimeAsync(5000);

  expect(save).toHaveBeenLastCalledWith("a");
  expect(saver.state).toBe("saved");
});

test("stops on a conflict until the caller resumes, keeping new text", async () => {
  const save = vi.fn(async (_: string) => {}).mockRejectedValueOnce(new ApiError(409, "changed"));
  const saver = new Saver(save, () => {});
  saver.queue("a");
  await vi.advanceTimersByTimeAsync(800);
  saver.queue("ab");
  await vi.advanceTimersByTimeAsync(20000);
  expect(saver.state).toBe("conflict");
  expect(save).toHaveBeenCalledTimes(1);

  await saver.resume();
  expect(save).toHaveBeenLastCalledWith("ab");
  expect(saver.state).toBe("saved");
});

test("does not save after it was stopped", async () => {
  const save = vi.fn(async (_: string) => {});
  const saver = new Saver(save, () => {});
  saver.queue("a");
  await saver.stop();
  saver.queue("b");
  await vi.advanceTimersByTimeAsync(9000);
  expect(save).not.toHaveBeenCalled();
});
