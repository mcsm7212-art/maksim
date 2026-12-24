'use client';
import { useEffect, useRef, useState, type TextareaHTMLAttributes } from 'react';
import LicenseNote, { type NotePro } from './LicenseNote';

/** The text of a request to a pro the client already found, with the license note under it (components/LicenseNote). */
export default function AskText({ pro, onInput, ...rest }: { pro?: NotePro | null } & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const [words, setWords] = useState(''); const box = useRef<HTMLTextAreaElement>(null);
  // What was typed before the page's script loaded is read too; a draft put back by the form comes as an "input" event.
  useEffect(() => { setWords(box.current?.value ?? ''); }, []);
  return <><textarea ref={box} {...rest} onInput={(e) => { setWords(e.currentTarget.value); onInput?.(e); }} /><LicenseNote words={words} pro={pro} /></>;
}
