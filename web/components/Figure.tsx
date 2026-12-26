/* eslint-disable @next/next/no-img-element */
import FigStand from './FigStand';
import NoPhoto from './NoPhoto';
import { ourFile } from '@/lib/photos';

// Pro photo. A full-height cutout (transparent background) stands in the scene with a rim glow in the pro's colour.
// A normal photo fills the frame. With neither, shows the NovaFides silhouette lit in the pro's accent colour.
/** `alt`: "" where the pro's name is written right next to the picture (a card, a table head), so it is not read twice.
 *  `big`: the hero picture of a pro page, the page's largest picture: it loads first (Part 8, speed). */
export default function Figure({ name, accent, big, alt, ...p }: { name: string; accent: string; photo?: string | null; figure?: string | null; big?: boolean; alt?: string }) {
  const photo = ourFile(p.photo), figure = ourFile(p.figure);
  return (
    <span className={`fig-sil${big ? ' big' : ''}${figure ? ' cut' : ''}`} style={{ ['--acc' as string]: accent }}>
      {figure
        // A cut-out figure stands on the floor: the shadow is tied to the picture, so it is always right under the shoes.
        ? <FigStand src={figure} alt={alt ?? name} eager={big} />
        : photo ? <img src={photo} alt={alt ?? name} loading={big ? 'eager' : 'lazy'} fetchPriority={big ? 'high' : undefined} style={{ objectFit: 'cover', width: '100%', height: '100%', bottom: 0 }} />
        : <NoPhoto name={name} alt={alt} big={big} />}
    </span>
  );
}
