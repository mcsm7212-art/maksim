import { cache } from 'react';
import { extra } from './read';
import { supabaseServer } from './supabase/server';

const kinds = cache(async (uid: string): Promise<string[]> => ((extra(await (await supabaseServer()).from('profiles').select('notes_off').eq('id', uid).maybeSingle())?.notes_off as string[] | null) ?? []));
/** Whether this person has switched off a kind of notifications ("Who can contact me"; the kinds are the database's own: note_kind). A page that
 *  promises one says so then (components/NotesOff). Without an answer of the database the promise stands. */
export const notesOff = async (uid: string | null | undefined, kind: 'answers' | 'friends' | 'newpros' | 'home'): Promise<boolean> => Boolean(uid) && (await kinds(uid!)).includes(kind);
