/** Stars for a score, rounded to whole stars, read out by a screen reader with the label ("4 of 5 stars"). */
export default function Stars({ n, label }: { n: number; label: string }) {
  const k = Math.max(0, Math.min(5, Math.round(n)));
  return <span className="stars" role="img" aria-label={label}>{'★'.repeat(k)}<span className="mu2">{'★'.repeat(5 - k)}</span></span>;
}
