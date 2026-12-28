/**
 * Puts `form.requestSubmit()` in browsers that lack it: Safari before 16, so an iPhone on iOS 15. It sends a form as a tap on its button
 * would, and three things here rely on it: the sign-in code once it is in (auth.ts), the answer kept through sign-in (pending-answer.ts),
 * and a form that waited for its photo (submit-once.ts). A browser that has its own keeps it.
 *
 * It taps the button, which such a browser does support: the form is checked, and whoever listens for it being sent still hears of it.
 * `form.submit()` would do neither.
 */
export function addRequestSubmit(proto: HTMLFormElement = HTMLFormElement.prototype): void {
  if (typeof proto.requestSubmit === 'function') return;
  proto.requestSubmit = function (this: HTMLFormElement, submitter?: HTMLElement | null): void {
    if (submitter) {
      submitter.click();
      return;
    }
    // No button was named. One of the form's own could send its name and value along, so a nameless one is tapped and taken away.
    const nameless = document.createElement('button');
    nameless.type = 'submit';
    nameless.hidden = true;
    this.append(nameless);
    nameless.click();
    nameless.remove();
  };
}
