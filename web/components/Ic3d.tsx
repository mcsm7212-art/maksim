/* eslint-disable @next/next/no-img-element */
/** 3D copper icon from the NovaFides icon kit (public/icons/3d). Decorative: the text next to it says what it is.
 *  Small copies (public/icons/3d/s, 96 and 192 px) serve the usual 30-60 px sizes; the 512 px file only big ones (Part 8, speed). */
export type Ic3dName = 'plumbing' | 'electrical' | 'handyman' | 'construction' | 'emergency' | 'photo-search' | 'verified' | 'reviews' | 'chat' | 'calendar' | 'company' | 'location';
export default function Ic3d({ name, size = 40, className = '' }: { name: Ic3dName; size?: number; className?: string }) {
  return <img src={`/icons/3d/s/${name}-192.webp`} srcSet={`/icons/3d/s/${name}-96.webp 96w, /icons/3d/s/${name}-192.webp 192w, /icons/3d/${name}.webp 512w`} sizes={`${size}px`}
    alt="" aria-hidden width={size} height={size} loading="lazy" className={`ic3d-i ${className}`} style={{ width: size, height: size }} />;
}
