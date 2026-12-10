/**
 * Copy link and Share… for the organiser's invite link box (spec §6.7). Without scripts the link still sits in a
 * read-only box people can select; each button appears only where the browser can do what it says. A box that has a
 * message ready (`data-share-message`: "Aina invited you to Steamboat Night · … Answer here: …") shares and copies that, with
 * the link in it, instead of the bare link; its WhatsApp button is a plain link and needs nothing from here.
 */
export function initShareLinks(root: ParentNode = document): void {
  // The same box serves a message to copy (a textarea, with `data-share-text` on the box) as it does the organiser's link.
  for (const box of root.querySelectorAll<HTMLElement>('[data-share-link]')) {
    // Pages run this on every load; a box is wired once.
    if (box.dataset.shareReady) continue;
    box.dataset.shareReady = '1';
    const input = box.querySelector<HTMLInputElement | HTMLTextAreaElement>('[data-link-input]');
    const copy = box.querySelector<HTMLButtonElement>('[data-copy-link]');
    // Copy message sits beside the words it copies, a little way from the link, so it is looked for in the whole section.
    const scope = box.closest<HTMLElement>('[data-share-scope]') ?? box;
    const copyMessage = scope.querySelector<HTMLButtonElement>('[data-copy-message]');
    const messageStatus = scope.querySelector<HTMLElement>('[data-message-status]');
    const share = box.querySelector<HTMLButtonElement>('[data-share-button]');
    const status = box.querySelector<HTMLElement>('[data-copy-status]');
    if (!input) continue;
    const say = (text: string) => { if (status) status.textContent = text; };
    const sayAboutMessage = (text: string) => { (messageStatus ?? status)?.replaceChildren(text); };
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

    if (copyMessage && box.dataset.shareMessage !== undefined && typeof navigator.clipboard?.writeText === 'function') {
      copyMessage.hidden = false;
      copyMessage.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(box.dataset.shareMessage ?? '');
          sayAboutMessage('Message copied');
        } catch {
          sayAboutMessage('Select the message and copy it.');
        }
      });
    }

    if (share && typeof navigator.share === 'function') {
      share.hidden = false;
      share.addEventListener('click', () => {
        // Closing the share sheet without sharing rejects; that's not an error worth showing.
        // A link is shared as a link; a message (`data-share-text`, or one ready beside the link) as the words in it.
        const content = box.dataset.shareMessage !== undefined ? { title: box.dataset.shareTitle, text: box.dataset.shareMessage }
          : box.dataset.shareText !== undefined ? { title: box.dataset.shareTitle, text: input.value }
            : { title: box.dataset.shareTitle, url: input.value };
        navigator.share(content).catch(() => {});
      });
    }
  }
}
