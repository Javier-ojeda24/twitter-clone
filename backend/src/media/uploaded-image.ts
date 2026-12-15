/** The part of a multer memory-storage file this app uses (declared locally: no @types/multer). */
export interface UploadedImage {
  buffer: Buffer;
  size: number;
}
