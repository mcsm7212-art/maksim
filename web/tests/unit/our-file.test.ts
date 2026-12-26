// Which addresses of pictures the pages show (lib/photos.ts ourFile): files of this site, and nothing that only looks like one.
//   npx tsx --conditions=react-server tests/unit/our-file.test.ts
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://store.test'; process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'x';
import assert from 'node:assert/strict';

const U = '0e000000-0000-4000-8000-000000000001', HERE = `https://store.test/storage/v1/object/public/photos/${U}`;
let n = 0; const is = (got: unknown, want: unknown, words: string) => { assert.deepEqual(got, want, words); n++; };

(async () => {
  const { ourFile, ourPhotos, ourShots, ownChatPhoto, ownClosedPhoto, ownPhotoUrl } = await import('../../lib/photos');
  const ours = [`${HERE}/work-hdm-1790000000000-1200x900.jpg`, `${HERE}/work-hdm-1790000000000-1200x900.t.jpg`, `${HERE}/avatar-1790000000000-abcde.webp`,
    `/chat-photo/${U}/chat-1790000000000-ab1cd.jpg`, `/closed-photo/${U}/post-1790000000000-ab1cd.jpg`, `/closed-photo/${U}/lounge-1790000000000-ab1cd.jpg`,
    '/test-pros/p1.webp', '/icons/a_b-1.svg', 'blob:https://novafides.test/2f1c'];
  for (const u of ours) is(ourFile(u), u, `ours: ${u}`);
  const not = ['https://evil.test/a.jpg', 'http://store.test/storage/v1/object/public/photos/x/a.jpg', 'https://store.test.evil.test/storage/v1/object/public/photos/x/a.jpg',
    'https://store.test/storage/v1/object/public/other/x/a.jpg', `${HERE}/../../../../../auth/v1/logout.jpg`, `${HERE}/%2e%2e/a.jpg`, `${HERE}/%2E%2E/a.jpg`, `${HERE}\\a.jpg`,
    '//evil.test/a.jpg', '/\\evil.test/a.jpg', '/auth/signout', '/chat-photo/x.jpg', `/chat-photo/${U}/work-1790000000000-ab1cd.jpg`, `/closed-photo/${U}/chat-1790000000000-ab1cd.jpg`,
    `/chat-photo/${U}/chat-1790000000000-ab1cd.jpg?x=1`, '/api/qr/x.svg?to=//evil.test', 'javascript:alert(1)', 'data:image/svg+xml,<svg/>', ' /test-pros/p1.webp', '', null, undefined];
  for (const u of not) is(ourFile(u), null, `not ours: ${u}`);
  is(ourPhotos([ours[0], not[0]!, null, ours[4]]), [ours[0], ours[4]], 'a list keeps only ours, in order');
  is(ourPhotos(null), [], 'no list'); is(ourShots([{ id: 1, url: ours[0] }, { id: 2, url: not[0]! }]), [{ id: 1, url: ours[0] }], 'photo records'); is(ourShots(undefined), [], 'no records');
  is([ownPhotoUrl(ours[0], U), ownPhotoUrl(ours[0], U.replace('1', '2').replace('0e', '0f')), ownPhotoUrl(`${HERE}/../x/a.jpg`, U)], [true, false, false], 'an own photo');
  is(['%2D', '%2e', '?x=1', '#a', ' ', '/a', '\\'].map((x) => ownPhotoUrl(ours[0].replace('.jpg', `${x}.jpg`), U)), Array(7).fill(false), 'an address written another way is not one of the site’s own: the same file has one address');
  is([ownChatPhoto(ours[3], U), ownChatPhoto(ours[4], U), ownChatPhoto(ours[3], U.replace('0e', '0f'))], [true, false, false], 'an own photo of a chat');
  is([ownClosedPhoto(ours[4], U), ownClosedPhoto(ours[3], U), ownClosedPhoto(ours[5], U.replace('0e', '0f'))], [true, false, false], 'an own closed photo');
  console.log(`our-file: ${n} passed`);
})().catch((e) => { console.error(e); process.exit(1); });
export {};
