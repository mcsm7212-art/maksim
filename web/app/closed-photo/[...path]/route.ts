import { closedPhotoPath } from '@/lib/photos';
import { privatePhoto } from '@/lib/private-photo';

// A photo of a post for friends or of the Pro Lounge (storage "closed", 0095): its owner, moderators and whoever may read
// that post get it.
export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  return privatePhoto('closed', closedPhotoPath((await params).path ?? []));
}
