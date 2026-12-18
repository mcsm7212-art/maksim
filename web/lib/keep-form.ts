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
  const fd = new FormData(e.currentTarget);
  const by = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | HTMLInputElement | null;
  if (by?.name) fd.append(by.name, by.value);
  startTransition(() => run(fd));
}
