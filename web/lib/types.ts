import type { WorkPhoto } from './photo-info';
import type { Tier, Trade } from './catalog';

/** The insurance documents an admin saw: general liability, workers' compensation, or both. */
export type InsuranceKind = 'liability' | 'workers_comp' | 'both';

export type Base = 'dark' | 'graphite' | 'light' | 'teal';

export interface Company {
  isDemo?: boolean;
  id: string;
  slug: string;
  name: string;
  trade: Trade;
  accent: string;
  base: Base;
  city: string;
  license: string | null;
  /** 'pending': a license number NovaFides has not checked yet (only the company's own people see such a page). */
  licenseState?: 'verified' | 'pending' | 'none';
  since: number | null;
  warrantyMonths: number;
  about: string;
  logoUrl: string | null;
  rating: number | null;
  reviewCount: number;
  /** Reviews that count in the rating (weight above 0): the average shows from three of them. */
  counted?: number;
}

export interface SkillScores {
  punctuality: number;
  workmanship: number;
  cleanliness: number;
  communication: number;
  pricing: number;
}

export interface ProService {
  id: string;
  jobs: number;
  /** Pro's Standard price; null = use market average */
  price: number | null;
}

/** A job the pro added in their own words, beside the site's list (its name is English, as the pro wrote it). */
export interface OwnJob {
  /** its number in pro_custom_services: `own=` in the address of the booking form */
  id: number;
  name: string;
  /** null: no price set */
  price: number | null;
  category: string | null;
}

export interface Review {
  id: string;
  who: string;
  date: string; // ISO
  service: string;
  tier: Tier;
  /** The skills the client rated (each is optional; null = not rated). */
  scores: { [K in keyof SkillScores]: number | null };
  /** The review's stars: the overall rating, or for an older review the average of its skills. */
  stars: number;
  text: string;
  reply?: string | null;
  /** When the pro replied (ISO). */
  replyDate?: string | null;
  /** The reply was written by the office of this company, not by the technician (null: by the pro). */
  replyOffice?: string | null;
  resolved?: boolean;
  /** How much this review counts in the rating, 0..1 (every review stays visible) */
  weight?: number;
  /** Why it counts less: competitor | harsh | praise | resolved */
  why?: string | null;
  helpful?: number;
}

export interface Pro {
  memberSince?: string | null;
  id: string;
  slug: string;
  name: string;
  company: Company | null;
  /** The name a one-person business works under, shown instead of "Independent" (never for a company technician,
   *  and hidden while a name that claims a license has no checked license behind it). */
  businessName?: string | null;
  trade: Trade;
  /** The pro's own trade name when trade = 'other'. */
  customTrade: string | null;
  tiers: Tier[];
  years: number;
  area: string;
  bio: string;
  /** Free text: where the pro worked, what they are best at */
  experience: string;
  /** Short skill tags, e.g. "Tankless water heaters" */
  skillTags: string[];
  /** Work photos uploaded by the pro (portfolio) */
  photos: WorkPhoto[];
  languages: string[];
  license: string | null;
  /** License checked: the one the pro works under (own, or a checked company's), as `license` */
  verified: { license: boolean; id: boolean; insured: boolean };
  /** Where `license` comes from: the pro's own, or the checked company's */
  licenseFrom?: 'own' | 'company' | null;
  /** Works in a company, also while clients cannot see that company yet (it is being checked) */
  inCompany?: boolean;
  /** License number sent and waiting for the NovaFides check, or an old license that ran out */
  licenseState: 'verified' | 'pending' | 'expired' | 'none';
  /** When NovaFides checked each item (ISO), if known */
  checkedAt: { license: string | null; id: string | null; insured: string | null };
  /** The kind of insurance the admin saw (0086), named next to it: "Liability insurance". Null when not known. */
  insuranceKind?: InsuranceKind | null;
  /** New profile that NovaFides has not checked yet: shown to clients with a "New · not checked yet" label. */
  unchecked?: boolean;
  /** The page is closed (status suspended): only the pro, their office and the admins still see it. */
  closed?: boolean;
  photoUrl: string | null;
  /** Full-height cutout (transparent background) for the big figure on the pro page */
  figureUrl: string | null;
  uniform: string | null;
  accent: string;
  base: Base;
  online: boolean;
  /** Joined during the free launch period */
  founding: boolean;
  /** City the pro is working in right now (when online) */
  onlineArea: string | null;
  /** Approximate place and radius the pro chose when going online (rounded to about 1 km). */
  onlineSpot?: { lat: number; lng: number; radius: number } | null;
  /** Example profile for the launch: labeled, never bookable, never counted as available */
  isDemo: boolean;
  /** Taking new jobs (a pause with an end date ends by itself) */
  accepting: boolean;
  /** Paused until this date (YYYY-MM-DD), if the pro set one */
  pausedUntil: string | null;
  /** Online now AND takes urgent calls */
  urgent: boolean;
  /** Extra call-out fee for urgent visits, if the pro set one */
  urgentFee: number | null;
  responseMin: number | null;
  /** The visit fee the pro set (0: comes for free), or null: the pro has not said. */
  tripFee: number | null;
  /** Phone and call hours the pro chose to show (null = not shown) */
  publicPhone?: string | null; callFrom?: 'all' | 'clients'; callDays?: Record<string, { start: string; end: string }> | null; callPause?: boolean; hidePaused?: boolean; minJob?: number | null;
  /** Links to the pro's profiles on other review sites, and when an admin checked them. */
  extLinks?: Record<string, string>;
  extCheckedAt?: string | null;
  /** Service area: center and radius in miles, if the pro set it on the map */
  serviceArea?: { lat: number; lng: number; radius: number; polygon?: [number, number][] | null } | null;
  callHours?: string | null;
  rating: number | null;
  reviewCount: number;
  /** Reviews that count in the rating (weight above 0): the average shows from three of them. */
  counted?: number;
  /** How many public reviews have 5, 4, 3, 2 and 1 stars (in that order). */
  starCounts?: number[];
  /** Cautious score for ordering: few reviews are pulled toward the platform average */
  rankScore?: number | null;
  jobs: number;
  skills: { [K in keyof SkillScores]: number | null } | null; // averages 1..5 of the reviews that rated each skill
  services: ProService[];
  /** Jobs the pro turned off in their list (an old link to one of them books nothing). */
  servicesOff?: string[];
  /** The pro's own jobs, as they added them (one that waits for a license check is not here). Which of them the pro may take now
   *  and at what price: `ownOffered` and `lowestOffer` in components/ProCard.tsx. */
  ownJobs?: OwnJob[];
  reviews: Review[];
  /** weekday 0..6, hours "08:00" */
  availability: { weekday: number; start: string; end: string }[];
  /** Busy time ranges (ISO): NovaFides jobs and blocks imported from the pro's own calendar */
  busy: { start: string; end: string }[];
  /** The booked times could not be read (the database did not answer): no free time is promised for this pro. */
  busyUnknown?: boolean;
}
