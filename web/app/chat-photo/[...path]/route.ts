import { chatPhotoPath } from '@/lib/photos';
import { privatePhoto } from '@/lib/private-photo';

// A private chat photo (storage "chat", 0079): the sender, the people of the chat and moderators get it.
export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  return privatePhoto('chat', chatPhotoPath((await params).path ?? []));
}
