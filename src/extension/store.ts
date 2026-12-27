import type { Memento } from 'vscode';

/**
 * Writes to the global state one after another.
 *
 * VS Code sends each write back to the extension, and the copy that arrives replaces the whole state. A value that is
 * changed between a write and its copy is lost, for example colors chosen just after a page turn. The copy arrives
 * before the promise of the write resolves, so nothing is lost when the next write waits for that.
 */
export class Store {
  readonly #pending = new Map<string, unknown>();
  #writing: Promise<void> | undefined;

  constructor(private readonly state: Pick<Memento, 'get' | 'update'>) {}

  get<T>(key: string): T | undefined {
    return this.#pending.has(key) ? (this.#pending.get(key) as T) : this.state.get<T>(key);
  }

  set(key: string, value: unknown): Promise<void> {
    this.#pending.set(key, value);
    return (this.#writing ??= this.#write());
  }

  async #write(): Promise<void> {
    try {
      for (const [key, value] of this.#pending) {
        try {
          await this.state.update(key, value);
        } finally {
          // A newer value for the same key goes to the end of the queue.
          const newest = this.#pending.get(key);
          this.#pending.delete(key);
          if (newest !== value) this.#pending.set(key, newest);
        }
      }
    } finally {
      this.#writing = undefined;
    }
  }
}
