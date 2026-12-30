'use client';
import extraRecordings from "./recordings.json";
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

// Keep exact studio transcripts together. No addresses, quotes, names or free text.
export const lines = {
  hello: "Hi! I'm your home repair guide. What can I help you with today?",
  room: 'Choose a room, then tap the item that needs a little help.',
  drain: 'Is it just this drain, or are other drains slow too?',
  leak: "Do you see water only when you use the sink, or even when it's off?",
  heat: 'Is it just one faucet or shower, or is it the whole house?',
  tv: 'Do you already have a wall mount for your TV?',
  door: 'Did it start rubbing after you changed the flooring, or did it happen over time?',
  toilet: 'Does the toilet keep running, or does it refill every so often?',
  thanks: "Got it. Let's see who can help.",
  unsure: "That's okay. You can tell a pro what you've noticed.",
  pick: 'What matters most to you? Someone nearby, the earliest visit, a lower price, or the best match?',
};
const records = new Map(Object.entries(lines).map(([id, text]) => [text, '/guide/en/' + id + '.mp3']));
for (const [script, id] of Object.entries(extraRecordings)) records.set(script, '/guide/en/' + id + '.mp3');
export function askInEnglish(svc: string) {
  switch (svc) {
    case 'sink-tub-or-shower-drain-clearing': return lines.drain;
    case 'under-sink-leak-repair': return lines.leak;
    case 'water-heater-repair': return lines.heat;
    case 'tv-wall-mounting': return lines.tv;
    case 'door-repair-and-adjustment': return lines.door;
    case 'running-toilet-repair': return lines.toilet;
    default: return '';
  }
}

// Opt-in is per tab. One audio channel across room, browser navigation and results.
const key = 'nf_guide_en_voice';
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
let enabled: boolean | undefined;
export function englishOn() {
  if (enabled !== undefined) return enabled;
  try { return sessionStorage.getItem(key) === '1'; } catch { return false; }
}
type Player = { token: object; stop: () => void };
let current: Player | null = null;
let audio: HTMLAudioElement | undefined;
export function stopVoice(token?: object) {
  if (current && (!token || current.token === token)) current.stop();
}
export function setEnglish(on: boolean) {
  stopVoice();
  enabled = on;
  try { if (on) sessionStorage.setItem(key, '1'); else sessionStorage.removeItem(key); } catch { /* page only */ }
  listeners.forEach(fn => fn());
}
type PlayState = 'off'|'on'|'missing';
function speak(token: object, text: string, lang: string, update: (state: PlayState) => void) {
  stopVoice();
  if (!text || document.hidden) return;
  let timeout = 0, clean = () => {};
  function finish(state: PlayState = 'off') {
    if (current !== player) return;
    current = null; window.clearTimeout(timeout); clean(); update(state);
  }
  const player: Player = {token, stop: () => finish()};
  current = player; update('on');
  function synth() {
    if (current !== player) return;
    window.clearTimeout(timeout); clean(); clean = () => {};
    try {
      const engine = window.speechSynthesis;
      if (!engine || typeof SpeechSynthesisUtterance === 'undefined') { finish('missing'); return; }
      const available = () => engine.getVoices().filter(v => v.localService && v.lang.toLowerCase().split(/[-_]/)[0] === lang);
      const read = () => {
        if (current !== player) return;
        window.clearTimeout(timeout); clean();
        const voices = available();
        const voice = voices.find(v => lang === 'en' && /^en[-_]us$/i.test(v.lang)) ?? voices.find(v => v.default) ?? voices[0];
        if (!voice) { finish('missing'); return; }
        const u = new SpeechSynthesisUtterance(text);
        u.voice = voice; u.lang = voice.lang; u.rate = .98;
        clean = () => { u.onend = u.onerror = null; try { if (engine.speaking || engine.pending) engine.cancel(); } catch { /* interrupted */ } };
        u.onend = () => finish();
        u.onerror = () => finish('missing');
        timeout = window.setTimeout(() => finish('missing'), 25000);
        try { engine.speak(u); } catch { finish('missing'); }
      };
      if (available().length) read();
      else {
        // Some browsers populate voices asynchronously on the first interaction.
        engine.addEventListener?.('voiceschanged', read);
        clean = () => engine.removeEventListener?.('voiceschanged', read);
        timeout = window.setTimeout(read, 900);
      }
    } catch { finish('missing'); }
  }
  const path = lang === 'en' ? records.get(text) : null;
  if (!path || typeof Audio === 'undefined') { synth(); return; }
  try {
    // Reuse the element unlocked by the initial tap. No eager downloads.
    const a = audio ??= new Audio();
    let valid = true;
    const fallback = () => { if (valid && current === player) synth(); };
    clean = () => { valid = false; a.onerror = a.onended = a.onplaying = null; a.pause(); };
    a.src = path;
    a.onended = () => finish();
    a.onerror = fallback;
    a.onplaying = () => window.clearTimeout(timeout);
    timeout = window.setTimeout(fallback, 4500);
    a.play()?.catch(fallback);
  } catch { synth(); }
}

// Switching hover or focus never triggers audio. Only the committed step changes.
export function useVoice(step = '') {
  const token = useRef({});
  const [state, set] = useState<PlayState>('off');
  const on = useSyncExternalStore(subscribe, englishOn, () => false);
  const triggered = useRef('');
  useEffect(() => {
    const id = token.current;
    const cancel = () => stopVoice(id);
    const visibility = () => { if (document.hidden) cancel(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', cancel);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', cancel); cancel();
    };
  }, []);
  useEffect(() => {
    const id = token.current;
    set(s => s === 'missing' ? 'off' : s);
    if (step && triggered.current === step) { triggered.current = ''; return; }
    triggered.current = '';
    if (!step || !englishOn() || document.hidden) return;
    const timer = window.setTimeout(() => {
      if (englishOn() && !document.hidden) speak(id, step, 'en', set);
    }, 190);
    return () => { window.clearTimeout(timer); stopVoice(id); };
  }, [step]);
  const replay = (text: string, lang: string) => {
    if (current?.token === token.current) stopVoice(token.current);
    else speak(token.current, text, lang, set);
  };
  const toggle = (english: string) => {
    if (englishOn()) { setEnglish(false); set('off'); }
    else { if (!step) triggered.current = english; setEnglish(true); speak(token.current, english, 'en', set); }
  };
  return { on, state, toggle, replay };
}
