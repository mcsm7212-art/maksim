'use client';
import { useEffect } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { isLive } from '@/lib/supabase/config';

/** Counts one profile view for the pro's own numbers (once per browser tab; the pro's own visits are ignored by the database). */
export default function ViewPing({ pro }: { pro: string }) {
  useEffect(() => {
    if (!isLive()) return;
    try { const k = `nf_view_${pro}`; if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); } catch { /* storage off: count anyway */ }
    supabaseBrowser().rpc('count_pro_view', { p: pro }).then(() => {}, () => {});
  }, [pro]);
  return null;
}
