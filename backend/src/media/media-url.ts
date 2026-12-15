/** Same-origin public path of a stored file, or null when there is none. */
export const mediaUrl = (file: string | null | undefined): string | null =>
  file ? `/media/${file}` : null;
