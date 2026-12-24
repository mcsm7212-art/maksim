'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Old links to the team part of the office page (/business#team: notifications about a new technician or a manager who
 *  waits for the owner, sent before the team had its own page) open the Team page. */
export default function TeamHash() {
  const router = useRouter();
  useEffect(() => { if (window.location.hash === '#team') router.replace('/business/team'); }, [router]);
  return null;
}
