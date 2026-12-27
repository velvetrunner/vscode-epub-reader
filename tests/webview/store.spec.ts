import { expect, test } from '@playwright/test';
import { Store } from '../../src/extension/store';

/** Like the global state of VS Code: each write comes back later and replaces everything. */
class EchoingState {
  saved: Record<string, unknown> = {};
  /** Called once, just before the first write comes back. */
  beforeEcho: (() => void) | undefined;
  #value: Record<string, unknown> = {};
  #scheduled: Promise<void> | undefined;

  get<T>(key: string, fallback?: T): T {
    return (this.#value[key] ?? fallback) as T;
  }

  update(key: string, value: unknown): Promise<void> {
    this.#value[key] = value;
    return (this.#scheduled ??= this.#send());
  }

  async #send(): Promise<void> {
    await pause(0);
    this.#scheduled = undefined;
    const sent = structuredClone(this.#value);
    await pause(5);
    this.saved = sent;
    await pause(5);
    this.beforeEcho?.();
    this.beforeEcho = undefined;
    this.#value = structuredClone(sent);
  }
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

test('the state of VS Code alone loses a value written just before the last write comes back', async () => {
  const state = new EchoingState();
  state.beforeEcho = () => void state.update('appearance', 'sepia');
  await state.update('position', 1);
  await pause(50);
  expect(state.get('appearance')).toBeUndefined();
  expect(state.saved).toEqual({ position: 1 });
});

test('the store keeps a value written at that moment', async () => {
  const state = new EchoingState();
  const store = new Store(state);
  let all: Promise<void> | undefined;
  state.beforeEcho = () => {
    void store.set('position', 2);
    all = store.set('appearance', 'sepia');
  };
  await store.set('position', 1);
  await all;
  expect(store.get('position')).toBe(2);
  expect(store.get('appearance')).toBe('sepia');
  expect(state.saved).toEqual({ position: 2, appearance: 'sepia' });
});

test('the store goes on after a write that fails', async () => {
  const saved: Record<string, unknown> = {};
  const store = new Store({
    get: () => undefined,
    update: async (key: string, value: unknown) => {
      if (value === 'bad') throw new Error('full');
      saved[key] = value;
    },
  } as ConstructorParameters<typeof Store>[0]);
  await expect(store.set('a', 'bad')).rejects.toThrow('full');
  await store.set('b', 'good');
  expect(saved).toEqual({ b: 'good' });
});
