import { BlobReader, BlobWriter, Uint8ArrayWriter, ZipReader, configure, type FileEntry } from '@zip.js/zip.js';
import { decodeText } from './text';

configure({ useWebWorkers: false });

/** The files of a book. Entries are unpacked only when they are asked for. */
export class Archive {
  private constructor(
    private readonly entries: Map<string, FileEntry>,
    private readonly loose: Map<string, FileEntry>,
  ) {}

  static async open(data: Uint8Array): Promise<Archive> {
    const zip = new ZipReader(new BlobReader(new Blob([data as Uint8Array<ArrayBuffer>])));
    const entries = new Map<string, FileEntry>();
    const loose = new Map<string, FileEntry>();
    for (const entry of await zip.getEntries()) {
      if (entry.directory) continue;
      entries.set(entry.filename, entry);
      // Many tools write UTF-8 names without the flag that says so, and the name is then read as CP437.
      for (const name of [entry.filename, new TextDecoder().decode(entry.rawFilename)]) {
        const key = looseName(name);
        if (!loose.has(key)) loose.set(key, entry);
      }
    }
    return new Archive(entries, loose);
  }

  names(): string[] {
    return [...this.entries.keys()];
  }

  has(name: string): boolean {
    return !!this.find(name);
  }

  size(name: string): number {
    return this.find(name)?.uncompressedSize ?? 0;
  }

  /** Whether any file needs a ZIP password. */
  get encrypted(): boolean {
    return [...this.entries.values()].some(entry => entry.encrypted);
  }

  async text(name: string): Promise<string | null> {
    const bytes = await this.find(name)?.getData(new Uint8ArrayWriter());
    return bytes ? decodeText(bytes, name) : null;
  }

  async blob(name: string): Promise<Blob | null> {
    return (await this.find(name)?.getData(new BlobWriter())) ?? null;
  }

  /** Falls back to a name that differs only in case, percent-encoding or Unicode normalization. */
  private find(name: string): FileEntry | undefined {
    return this.entries.get(name) ?? this.loose.get(looseName(name));
  }
}

export function decodePath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

function looseName(name: string): string {
  return decodePath(name).replaceAll('\\', '/').replace(/^\.?\/+/, '').normalize('NFC').toLowerCase();
}
