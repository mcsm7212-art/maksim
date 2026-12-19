/* eslint-disable @next/next/no-img-element */
import FigStand from './FigStand';

// Pro photo. A full-height cutout (transparent background) stands in the scene with a rim glow in the pro's colour.
// A normal photo fills the frame. With neither, shows the NovaFides silhouette lit in the pro's accent colour.
/** `alt`: "" where the pro's name is written right next to the picture (a card, a table head), so it is not read twice. */
export default function Figure({ name, accent, photo, figure, big, alt }: { name: string; accent: string; photo?: string | null; figure?: string | null; big?: boolean; alt?: string }) {
  const src = figure || photo || '/silhouette.webp';
  const fill = !figure && photo;
  return (
    <span className={`fig-sil${big ? ' big' : ''}${figure ? ' cut' : ''}`} style={{ ['--acc' as string]: accent }}>
      {figure
        // A cut-out figure stands on the floor: the shadow is tied to the picture, so it is always right under the shoes.
        ? <FigStand src={src} alt={alt ?? name} eager={big} />
        : <img src={src} alt={alt ?? (photo ? name : `${name}: photo coming soon`)} loading={big ? 'eager' : 'lazy'} style={fill ? { objectFit: 'cover', width: '100%', height: '100%', bottom: 0 } : undefined} />}
    </span>
  );
}
