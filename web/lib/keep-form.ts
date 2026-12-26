import { startTransition } from 'react';

/**
 * Sends a form the way pressing its button does: the browser checks the fields, then onSubmit and the action run.
 * form.requestSubmit() does that, but Safari before 16 (iOS 15) has none, and there the call threw: after the email
 * code a guest's request was not sent. There a hidden submit button is pressed instead, which is the same thing
 * (it has no name, so it adds nothing to the form data).
 */
export function sendForm(form: HTMLFormElement | null | undefined) {
  if (!form) return;
  if (typeof form.requestSubmit === 'function') { form.requestSubmit(); return; }
  const b = document.createElement('button'); b.type = 'submit'; b.hidden = true;
  form.appendChild(b); try { b.click(); } finally { b.remove(); }
}

/**
 * React 19 empties a form after its action has run, even when the server answered with an error,
 * so a person who got one field wrong lost everything else they had typed (name, phone, description).
 * Call this at the end of a form's onSubmit: it sends the same form data to the same action,
 * but without that automatic emptying. The form's own action={...} stays as the fallback
 * for a browser without JavaScript.
 */
export function sendKeeping(e: React.FormEvent<HTMLFormElement>, run: (fd: FormData) => void) {
  if (e.defaultPrevented) return;
  e.preventDefault();
  const form = e.currentTarget as HTMLFormElement & { nfFlush?: () => Promise<void> };
  const by = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | HTMLInputElement | null;
  const go = () => { const fd = new FormData(form); if (by?.name) fd.append(by.name, by.value); startTransition(() => run(fd)); };
  if (!form.nfFlush) { go(); return; }
  // Photos still uploading, or waiting after a failed upload, go up first (a form with photos is marked data-flush).
  // If they cannot, the photo picker says so and nothing is sent without them. One send at a time meanwhile, and nothing in
  // the form changes: what goes out is what the person pressed the button on.
  if (form.dataset.sending) return;
  form.dataset.sending = '1'; form.inert = true; const at = document.activeElement as HTMLElement | null;
  const free = () => { delete form.dataset.sending; form.inert = false; }; // (before the send: from there on React says what is locked)
  form.nfFlush().then(() => { free(); go(); }, () => { free(); at?.focus({ preventScroll: true }); /* the picker shows the message */ });
}
