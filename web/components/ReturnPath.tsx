'use client';

/** Keep search criteria and the fragment of a bookmarked page. Profile buttons may have a different destination. */
export default function ReturnPath({ back }: { back: string }) {
  return <input ref={(el) => {
    const form = el?.form;
    if (!el || !form) return;
    const keep = () => { if (location.pathname === back) el.value = back + location.search + location.hash; };
    form.addEventListener('submit', keep);
    return () => form.removeEventListener('submit', keep);
  }} type="hidden" name="back" defaultValue={back} />;
}
