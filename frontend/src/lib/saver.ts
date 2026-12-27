import { ApiError } from "./api";

export type SaveState = "saved" | "unsaved" | "saving" | "failed" | "conflict";

const DELAY = 800;
const RETRY_DELAY = 5000;

/**
 * Saves the latest version of a draft shortly after typing stops.
 *
 * Only one save runs at a time, so an older version can never land on top of a
 * newer one, and a failed save is retried with the latest text.
 */
export class Saver<Snapshot> {
  state: SaveState = "saved";
  error = "";
  private waiting: Snapshot | null = null;
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;

  constructor(
    private readonly save: (snapshot: Snapshot) => Promise<void>,
    private readonly onChange: () => void,
  ) {}

  queue(snapshot: Snapshot) {
    if (this.stopped) return;
    this.waiting = snapshot;
    if (this.state === "conflict") return;
    if (!this.running) this.set("unsaved");
    this.schedule(DELAY);
  }

  /** Save now; resolves when nothing is waiting or the save has failed */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.running ??= this.run().finally(() => { this.running = null; });
    return this.running;
  }

  /** Forget anything unsaved, for a deleted draft */
  async stop() {
    this.stopped = true;
    this.waiting = null;
    clearTimeout(this.timer);
    await this.running;
  }

  /** Accept changes again when the delete did not go through */
  restart() {
    this.stopped = false;
  }

  /** Continue after a conflict, once the caller has decided where to save */
  resume() {
    this.set("unsaved");
    return this.flush();
  }

  private async run() {
    while (this.waiting !== null && this.state !== "conflict") {
      const snapshot = this.waiting;
      this.waiting = null;
      this.set("saving");
      try {
        await this.save(snapshot);
      } catch (error) {
        if (this.stopped) return;
        this.waiting ??= snapshot;
        this.error = error instanceof Error ? error.message : "Could not save";
        // 404: deleted in another tab, 409: changed in another tab
        if (error instanceof ApiError && [404, 409].includes(error.status)) this.set("conflict");
        else {
          this.set("failed");
          this.schedule(RETRY_DELAY);
        }
        return;
      }
    }
    if (this.state === "saving") this.set("saved");
  }

  private schedule(delay: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), delay);
  }

  private set(state: SaveState) {
    this.state = state;
    this.onChange();
  }
}
