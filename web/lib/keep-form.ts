import { startTransition } from 'react';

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
