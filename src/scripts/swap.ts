/** The pieces of Astro's default swap (astro:transitions/client `swapFunctions`) this uses. */
export interface SwapFunctions {
  deselectScripts(doc: Document): void;
  swapRootAttributes(doc: Document): void;
  swapHeadElements(doc: Document): void;
  saveFocus(): () => void;
  swapBodyElement(newBody: Element, oldBody: Element): void;
}

/**
 * Astro's default swap rebuilds <body> and moves persisted elements (the rail) into it.
 * Moving an element resets its hover styles for a frame, so the label under the pointer
 * flickers out and fades back. Every page shares the rail + <main> layout, so swap just <main>.
 */
export function makeContentSwap(newDocument: Document, fns: SwapFunctions): () => void {
  return () => {
    fns.deselectScripts(newDocument);
    fns.swapRootAttributes(newDocument);
    fns.swapHeadElements(newDocument);
    const restoreFocus = fns.saveFocus();
    const oldMain = document.querySelector('main');
    const newMain = newDocument.querySelector('main');
    const sameLayout = oldMain && newMain && document.querySelector('.rail') && newDocument.querySelector('.rail');
    if (sameLayout) oldMain.replaceWith(document.adoptNode(newMain));
    else fns.swapBodyElement(newDocument.body, document.body);
    restoreFocus();
  };
}

let initialized = false;

/** Must run before initMorph, which wraps whatever swap is installed. */
export function initContentSwap(fns: SwapFunctions): void {
  if (initialized) return;
  initialized = true;
  document.addEventListener('astro:before-swap', ev => {
    const swapEvent = ev as Event & { newDocument: Document; swap: () => void };
    swapEvent.swap = makeContentSwap(swapEvent.newDocument, fns);
  });
}
