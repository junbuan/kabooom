/**
 * Copy link and Share… for the organiser's invite link box (spec §6.7). Without scripts the link still sits in a
 * read-only box people can select; each button appears only where the browser can do what it says.
 */
export function initShareLinks(root: ParentNode = document): void {
  // The same box serves a message to copy (a textarea, with `data-share-text` on the box) as it does the organiser's link.
  for (const box of root.querySelectorAll<HTMLElement>('[data-share-link]')) {
    // Pages run this on every load; a box is wired once.
    if (box.dataset.shareReady) continue;
    box.dataset.shareReady = '1';
    const input = box.querySelector<HTMLInputElement | HTMLTextAreaElement>('[data-link-input]');
    const copy = box.querySelector<HTMLButtonElement>('[data-copy-link]');
    const share = box.querySelector<HTMLButtonElement>('[data-share-button]');
    const status = box.querySelector<HTMLElement>('[data-copy-status]');
    if (!input) continue;
    const say = (text: string) => { if (status) status.textContent = text; };
    input.addEventListener('focus', () => input.select());

    if (copy && typeof navigator.clipboard?.writeText === 'function') {
      copy.hidden = false;
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(input.value);
          say('Copied');
        } catch {
          input.focus();
          input.select();
          say('Select the link and copy it.');
        }
      });
    }

    if (share && typeof navigator.share === 'function') {
      share.hidden = false;
      share.addEventListener('click', () => {
        // Closing the share sheet without sharing rejects; that's not an error worth showing.
        // A link is shared as a link; a message (`data-share-text`) as the words in it.
        const content = box.dataset.shareText !== undefined ? { title: box.dataset.shareTitle, text: input.value } : { title: box.dataset.shareTitle, url: input.value };
        navigator.share(content).catch(() => {});
      });
    }
  }
}
