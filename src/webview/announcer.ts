/** The only live region of the reader. Messages that come quickly one after another become the last of them. */
export class Announcer {
  readonly element = document.createElement('div');
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.element.className = 'announcer';
    this.element.setAttribute('role', 'status');
    this.element.setAttribute('aria-live', 'polite');
  }

  say(text: string, language?: string | null): void {
    clearTimeout(this.#timer);
    // Emptying it first makes a repeated message count as a change.
    this.element.replaceChildren();
    this.#timer = setTimeout(() => {
      const message = document.createElement('span');
      if (language) message.lang = language;
      message.textContent = text;
      this.element.append(message);
    }, 250);
  }
}
