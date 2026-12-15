/** Largest accepted image: 5 MB (S24, L38). */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Injection token for the directory where uploaded images live (overridable in tests). */
export const UPLOAD_DIR = Symbol('UPLOAD_DIR');

/** Stored names are always a random 32-hex id plus the extension of the detected type. */
export const STORED_NAME = /^[a-f0-9]{32}\.(jpg|png|webp)$/;
