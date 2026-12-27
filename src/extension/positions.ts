import type { Position } from '../shared/protocol';

/** The part of `vscode.workspace.fs` that the positions need, for one folder. */
export interface Files {
  /** Rejects when there is no such file. */
  read(name: string): Promise<string>;
  write(name: string, text: string): Promise<void>;
}

/**
 * The reading position of each book, in a file of its own.
 *
 * It is not in the global state of the extension. VS Code sends each write to the global state back, at once and again
 * after about 200 ms, and the copy replaces the whole state. With a write at each page turn, other values written in
 * between, such as the colors, are lost.
 */
export class Positions {
  readonly #waiting = new Map<string, Position>();
  #writing: Promise<void> | undefined;

  constructor(private readonly files: Files) {}

  async get(book: string): Promise<Position | null> {
    const waiting = this.#waiting.get(book);
    if (waiting) return waiting;
    try {
      const { cfi, fraction } = JSON.parse(await this.files.read(await fileName(book))) as Partial<Position>;
      return typeof cfi === 'string' && typeof fraction === 'number' ? { cfi, fraction } : null;
    } catch {
      return null;
    }
  }

  set(book: string, position: Position): Promise<void> {
    this.#waiting.set(book, position);
    return (this.#writing ??= this.#write());
  }

  /** One write at a time, and only the newest position of each book. */
  async #write(): Promise<void> {
    try {
      for (const [book, position] of this.#waiting) {
        try {
          await this.files.write(await fileName(book), JSON.stringify(position));
        } finally {
          const newest = this.#waiting.get(book)!;
          this.#waiting.delete(book);
          if (newest !== position) this.#waiting.set(book, newest);
        }
      }
    } finally {
      this.#writing = undefined;
    }
  }
}

/** The key of a book has its title, with signs that a file name cannot have. */
async function fileName(book: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(book)));
  return `${[...hash.subarray(0, 16)].map(byte => byte.toString(16).padStart(2, '0')).join('')}.json`;
}
