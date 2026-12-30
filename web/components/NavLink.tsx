'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/**
 * Header link that marks the page you are on: aria-current="page" on the link's own page, "true" on a page inside
 * its section (`also`: a pro page counts as "Find a pro", as in the phone's bottom bar).
 */
export default function NavLink({ href, also = [], exact, children }: { href: string; exact?: boolean; also?: string[]; children: React.ReactNode }) {
  const path = usePathname();
  const under = (x: string) => path === x || (x !== '/' && path.startsWith(x + '/'));
  const cur = path === href ? 'page' : (!exact && under(href)) || also.some(under) ? 'true' : undefined;
  return <Link href={href} aria-current={cur}>{children}</Link>;
}
