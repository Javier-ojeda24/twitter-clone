/** Client-side pre-validation of image uploads (S24: JPEG/PNG/WebP, max 5 MB). The server still decides by content. */
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp'
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024
const ALLOWED = new Set(IMAGE_ACCEPT.split(','))

/** Returns the user-facing error (same wording as the API) or null when the file may be sent. */
export function validateImage(file: File): string | null {
  if (!ALLOWED.has(file.type)) return 'Unsupported image type'
  if (file.size > IMAGE_MAX_BYTES) return 'Image too large'
  return null
}
