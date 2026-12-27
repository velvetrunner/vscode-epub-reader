import { expect, test } from '@playwright/test';
import { Positions, type Files } from '../../src/extension/positions';

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const at = (fraction: number) => ({ cfi: `epubcfi(/6/${fraction})`, fraction });

function folder() {
  const saved = new Map<string, string>();
  let writes = 0;
  const files: Files = {
    read: async name => saved.get(name) ?? Promise.reject(new Error('no such file')),
    write: async (name, text) => {
      writes++;
      await pause(5);
      saved.set(name, text);
    },
  };
  return { files, saved, writes: () => writes };
}

test('positions: each book has its own file, with a plain name', async () => {
  const { files, saved } = folder();
  const positions = new Positions(files);
  await Promise.all([positions.set('urn:isbn:1/../"Витоша"', at(0.1)), positions.set('две', at(0.2))]);
  expect([...saved.keys()].every(name => /^[0-9a-f]{32}\.json$/.test(name))).toBe(true);
  const later = new Positions(files);
  expect(await later.get('urn:isbn:1/../"Витоша"')).toEqual(at(0.1));
  expect(await later.get('две')).toEqual(at(0.2));
  expect(await later.get('три')).toBeNull();
});

test('positions: quick page turns end with the last one, and a reopened book gets it at once', async () => {
  const { files, writes } = folder();
  const positions = new Positions(files);
  let last: Promise<void> | undefined;
  for (let page = 1; page <= 20; page++) last = positions.set('книга', at(page));
  expect(await positions.get('книга')).toEqual(at(20));
  await last;
  expect(await new Positions(files).get('книга')).toEqual(at(20));
  expect(writes()).toBeLessThan(4);
});

test('positions: a damaged file or a failed write does not stop the reader', async () => {
  const { files, saved } = folder();
  await new Positions(files).set('книга', at(1));
  saved.set([...saved.keys()][0]!, '{"cfi":');
  expect(await new Positions(files).get('книга')).toBeNull();
  let full = true;
  const positions = new Positions({ ...files, write: (name, text) => (full ? Promise.reject(new Error('full')) : files.write(name, text)) });
  await expect(positions.set('книга', at(2))).rejects.toThrow('full');
  full = false;
  await positions.set('книга', at(3));
  expect(await positions.get('книга')).toEqual(at(3));
});
