// The house picture (home page): rooms, things in them and what goes wrong with each. The words are in one language
// (lib/house.ts takes them out of lib/house.json); every position is a point of the room photo, 1672 × 941.
export type Box = [number, number, number, number];
export type Danger = 'gas' | 'elec' | 'sewer' | 'water';
export type Problem = {
  id: string; /** the job of the catalog it leads to */ s: string; n: string; /** icon */ i: string;
  at?: [number, number]; /** what the camera shows */ v?: Box; /** x, from y, to y of falling water */ w?: [number, number, number];
  fx?: 'water' | 'burst' | 'spark' | 'cold' | 'sound' | 'smell'; /** label to the left of the point */ l?: 1;
  /** drawing over the photo */ ov?: string; /** state of the close-up photo */ cv?: string;
  /** shown in the room, not in the close-up */ rm?: 1; rat?: [number, number]; d?: Danger;
  /** 1: replaces or installs the thing itself, the first row; 2: other work; none: something is broken (rows.ts) */ k?: 1 | 2;
  /** the job is only the closest one of the catalog. 1: something is broken and the job is a replacement; 2: no such job in the list */ e?: 1 | 2;
};
/** A close-up photo that lies over the room: x, y and how many times smaller it is there. */
export type Closeup = { n: string; a: number; x: number; y: number; d: string; v: Record<string, Box> };
export type Thing = {
  id: string; n: string; x: number; y: number; b: Box[]; /** its name stands on the picture from the start */ m?: 1;
  /** the same on a small screen: a short word, the point (percent of the photo) and the way from the point to the word (px) */ w?: { n: string; x: number; y: number; dx: number; dy: number };
  /** a machine nobody on the site repairs: the picture says so */ na?: 1;
  o?: Box; /** its open door, from the "open" photo */ q?: Box; q2?: Box; cu?: Closeup; /** shut-off guide */ g?: string; /** the one trade of all its jobs */ tr?: string; p: Problem[];
};
export type Door = { id: string; to: string; x: number; y: number; b: Box[] };
export type Room = { id: string; n: string; z: Thing[]; nav?: Door[] };
export type Guide = {
  id: string; t: string; s: string[]; w?: string; r?: string; /** the thing whose door is open */ q?: string; cu?: string; cv?: string;
  v?: Box; /** one view and one drawing per step */ vs?: Box[]; ov?: string; ovs?: string[]; /** full-screen photo */ mac?: string;
};
export type HouseData = { rooms: Room[]; guides: Guide[]; labels: Record<string, string> };
