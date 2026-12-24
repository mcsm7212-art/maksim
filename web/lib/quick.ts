// The common problems a client starts from: the home page's first screen and the empty pages of a new client.
export const QUICK: [string, string, string][] = [
  ['💧', 'pipe-leak-repair', 'Water leak'], ['🚿', 'sink-tub-or-shower-drain-clearing', 'Clogged drain'], ['🚽', 'running-toilet-repair', 'Toilet keeps running'], ['🔥', 'water-heater-repair', 'No hot water'],
  ['⚡', 'troubleshooting-tripping-breaker-partial-outage', 'Breaker trips'], ['🔌', 'outlet-replacement', 'Outlet does not work'], ['📺', 'tv-wall-mounting', 'Mount a TV'], ['🚪', 'door-repair-and-adjustment', 'Door sticks'],
];

// These two are too broad for one job: the search page first asks where the problem is.
export const ASK_FIRST: Record<string, string> = { 'pipe-leak-repair': 'leak', 'sink-tub-or-shower-drain-clearing': 'clog' };

/** Where a common problem leads: the search for that job, or the question first for a broad one. */
export const quickHref = (id: string) => (ASK_FIRST[id] ? `/search?ask=${ASK_FIRST[id]}&trade=plumbing` : `/search?svc=${id}`);
