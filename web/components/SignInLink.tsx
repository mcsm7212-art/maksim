'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

/** "Sign in" that brings the person back to the page they were on (the home page goes to the account). */
export const loginHref = (path: string | null) =>
  !path || path === '/' || path.startsWith('/login') || path.startsWith('/auth') ? '/login' : `/login?next=${encodeURIComponent(path)}`;

/** On tap, the address with its ?query (e.g. /book?pro=alex), so the person comes back to the same request. */
export function withQuery(e: React.MouseEvent, path: string, go: (href: string) => void) {
  const full = location.pathname + location.search;
  if (full === path || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault(); go(loginHref(full));
}

export default function SignInLink({ className, children }: { className?: string; children: React.ReactNode }) {
  const path = usePathname(); const router = useRouter();
  return <Link href={loginHref(path)} className={className} onClick={(e) => withQuery(e, path, router.push)}>{children}</Link>;
}
