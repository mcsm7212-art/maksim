/** Takes words out of the address ("?again=save", "?say=sent"): a reload, a shared link or the Back button does not say them again. The
 *  router hears of it (its own copy of the address would bring them back with the next answer of a form): it listens from the end of
 *  the first draw on, so this waits for that. For an effect: gives back what stops it. */
export function dropWords(words: string[]): () => void {
  const later = setTimeout(() => {
    const u = new URL(location.href); if (!words.some((w) => u.searchParams.has(w))) return;
    for (const w of words) u.searchParams.delete(w);
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  });
  return () => clearTimeout(later);
}
