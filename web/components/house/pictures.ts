// Room pictures are immutable. Only changed views and zoom tiles move to a new URL.
// Close-ups and all untouched tiles keep the visitor's cached original.
const updatedRooms = new Set(['garage', 'garage-open', 'kitchen-open']);
const updatedTiles = new Set([
  'garage-11', 'garage-12', 'garage-20', 'garage-21', 'garage-31', 'garage-32',
  'garage-open-11', 'garage-open-12', 'garage-open-20', 'garage-open-21', 'garage-open-31', 'garage-open-32',
  'kitchen-open-12', 'kitchen-open-22',
]);
export const roomPicture = (id: string, size: '' | '-p' | '-s' | '-b' = '') =>
  `/house/${updatedRooms.has(id) ? 'v2' : 'v1'}/img/${id}${size}.webp`;
export const tilePicture = (key: string) =>
  `/house/${updatedTiles.has(key) ? 'v2' : 'v1'}/hi/${key}.webp`;
