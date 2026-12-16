'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** "Sign in" that brings the person back to the page they were on (the home page goes to the account). */
export const loginHref = (path: string | null) =>
  !path || path === '/' || path.startsWith('/login') || path.startsWith('/auth') ? '/login' : `/login?next=${encodeURIComponent(path)}`;

export default function SignInLink({ className, children }: { className?: string; children: React.ReactNode }) {
  const path = usePathname();
  return <Link href={loginHref(path)} className={className}>{children}</Link>;
}
