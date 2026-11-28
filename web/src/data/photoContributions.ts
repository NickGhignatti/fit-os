/** Sends meal photos, with the foods the person confirmed in them, to help retrain the food recogniser. */
export interface PhotoContributions {
  /**
   * Uploads a small copy of [photo] labelled with [classIds], the recogniser's ids of the foods
   * confirmed in it. The copy carries no account, device or location: only the pixels and the labels.
   */
  send(photo: Blob, classIds: readonly string[]): Promise<void>;
}

/** The bucket of supabase/migrations/20261128000000_photo_contributions.sql. */
const BUCKET = 'photo-contributions';
/** Twice the side the recogniser looks at: enough to retrain it, small enough to stay under the bucket's 100 KB. */
const LONGEST_SIDE_PIXELS = 448;
const JPEG_QUALITY = 0.8;

/** The object's name: a random id, then the sorted labels, as the bucket's policy expects ("<uuid>.pasta.tomato-sauce.jpg"). */
export const contributionName = (id: string, classIds: readonly string[]): string =>
  `${id}.${[...new Set(classIds)].sort().join('.')}.jpg`;

/** Draws the photo again at a small size; re-encoding also drops its metadata, such as where it was taken. */
const smallJpeg = async (photo: Blob): Promise<Blob> => {
  const bitmap = await createImageBitmap(photo);
  const scale = Math.min(1, LONGEST_SIDE_PIXELS / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
};

/** Uploads to a private Supabase Storage bucket that anyone may add to but nobody may read through the API. */
export class SupabasePhotoContributions implements PhotoContributions {
  constructor(
    private readonly url: string,
    private readonly key: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(photo: Blob, classIds: readonly string[]): Promise<void> {
    // publishable keys go in `apikey` alone; the older anon key is a JWT and is also the bearer
    const headers: Record<string, string> = { apikey: this.key, 'content-type': 'image/jpeg' };
    if (this.key.startsWith('eyJ')) headers.authorization = `Bearer ${this.key}`;
    const name = contributionName(crypto.randomUUID(), classIds);
    const response = await this.fetchImpl(`${this.url}/storage/v1/object/${BUCKET}/${name}`, {
      method: 'POST', headers, body: await smallJpeg(photo),
    });
    if (!response.ok) throw new Error(`photo contribution failed: ${response.status} ${await response.text()}`);
  }
}
