import { find, fold, foldQuery } from '../src/webview/fold';

const root = document.documentElement;

/* Theme */

const themes = document.querySelector<HTMLFieldSetElement>('#theme')!;
const systemDark = matchMedia('(prefers-color-scheme: dark)');

function showTheme(theme: string): void {
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  else delete root.dataset.theme;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const dark = theme === 'system' ? meta.media.includes('dark') : theme === 'dark';
    meta.content = dark ? '#003a5c' : '#c3dfec';
  }
}

const saved = root.dataset.theme ?? 'system';
themes.querySelector<HTMLInputElement>(`[value="${saved}"]`)!.checked = true;
showTheme(saved);
themes.hidden = false;
themes.addEventListener('change', event => {
  const theme = (event.target as HTMLInputElement).value;
  showTheme(theme);
  try {
    if (theme === 'system') localStorage.removeItem('theme');
    else localStorage.setItem('theme', theme);
  } catch {
    // The choice then lasts until the page is closed.
  }
});
systemDark.addEventListener('change', () => showTheme(root.dataset.theme ?? 'system'));

/* The search of the extension, on a few lines of text */

const query = document.querySelector<HTMLInputElement>('#query')!;
const count = document.querySelector<HTMLOutputElement>('#count')!;
const lines = [...document.querySelectorAll<HTMLElement>('#lines > p')].map(element => ({ element, folded: fold(element.textContent) }));

function search(): void {
  const wanted = foldQuery(query.value);
  let total = 0;
  for (const { element, folded } of lines) {
    const parts: (string | Node)[] = [];
    let at = 0;
    for (const { start, end } of find(folded, wanted)) {
      const mark = document.createElement('mark');
      mark.textContent = folded.original.slice(start, end);
      parts.push(folded.original.slice(at, start), mark);
      at = end;
      total++;
    }
    element.replaceChildren(...parts, folded.original.slice(at));
  }
  count.value = !wanted ? '' : total === 1 ? '1 match' : `${total || 'No'} matches`;
}

query.addEventListener('input', search);
for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-query]')) {
  button.disabled = false;
  button.addEventListener('click', () => {
    query.value = button.dataset.query!;
    search();
  });
}
search();
document.querySelector<HTMLElement>('#try')!.hidden = false;
