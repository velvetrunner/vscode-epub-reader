/** The build turns the module into this function: see `scopedPolyfills` in esbuild.mjs. */
declare module 'mathml-polyfills' {
  interface MathTransforms {
    readonly _plugins: Map<string, (element: Element) => Element | null | undefined>;
    _css: string;
    getCSSStyleSheet(): HTMLStyleElement;
    transform(root: Element): void;
  }
  export default function (
    document: Document,
    window: object,
    getComputedStyle: (element: Element) => CSSStyleDeclaration,
    requestAnimationFrame: (callback: () => void) => void,
    queueMicrotask: (callback: () => void) => void,
    ResizeObserver: unknown,
    HTMLElement: unknown,
    customElements: { define(): void },
  ): MathTransforms;
}

/** The build gives the adapted styles as text: see `temmlStyles` in esbuild.mjs. */
declare module 'temml/dist/Temml-STIX2.css' {
  const css: string;
  export default css;
}
