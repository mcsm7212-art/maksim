'use client';
import { useFormStatus } from 'react-dom';

/** The button of a plain form around a server action: it waits while the form is being sent, so a second tap does not
 *  send the same thing again (two quick taps on "Save job photos" saved every photo twice). */
export default function SubmitButton({ children, className, style, label }: { children: React.ReactNode; className?: string; style?: React.CSSProperties; /** what a screen reader says instead of the words on it */ label?: string }) {
  const { pending } = useFormStatus();
  return <button className={className} style={style} disabled={pending} aria-busy={pending} aria-label={label}>{children}</button>;
}
