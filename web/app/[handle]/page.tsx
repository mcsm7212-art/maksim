import { notFound, redirect } from 'next/navigation';
import ProPage, { generateMetadata as proMeta } from '../pro/[slug]/page';
import { movedTo, resolveHandle } from '@/lib/data';
import { titled } from '@/lib/i18n';

// Short address: novafides.com/max shows the pro page. Old addresses redirect to the current one.
type Props = { params: Promise<{ handle: string }>; searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata({ params, searchParams }: Props) {
  const slug = await resolveHandle((await params).handle);
  return slug ? proMeta({ params: Promise.resolve({ slug }), searchParams }) : titled('Page not found')();
}

export default async function ShortAddress({ params, searchParams }: Props) {
  const { handle } = await params;
  const slug = await resolveHandle(handle);
  if (!slug) notFound();
  if (slug !== handle) redirect(movedTo(`/${slug}`, await searchParams)); // an old address: the same page at the new one
  return ProPage({ params: Promise.resolve({ slug }), searchParams });
}
