import { notFound, redirect } from 'next/navigation';
import ProPage, { generateMetadata as proMeta } from '../pro/[slug]/page';
import { resolveHandle } from '@/lib/data';

// Short address: novafides.com/max shows the pro page. Old addresses redirect to the current one.
type Props = { params: Promise<{ handle: string }>; searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata({ params, searchParams }: Props) {
  const slug = await resolveHandle((await params).handle);
  return slug ? proMeta({ params: Promise.resolve({ slug }), searchParams }) : { title: 'Not found' };
}

export default async function ShortAddress({ params, searchParams }: Props) {
  const { handle } = await params;
  const slug = await resolveHandle(handle);
  if (!slug) notFound();
  if (slug !== handle) { // an old address: the same page at the new one, with what the link asked for (?photo=…)
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(await searchParams)) for (const x of [v].flat()) if (typeof x === 'string') q.append(k, x);
    redirect(`/${slug}${q.size ? `?${q}` : ''}`);
  }
  return ProPage({ params: Promise.resolve({ slug }), searchParams });
}
