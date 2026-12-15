/**
 * The avatar upload takes only the file part. An empty DTO makes the global ValidationPipe
 * (whitelist + forbidNonWhitelisted) answer 400 to any extra text field, like POST /tweets does.
 */
export class UploadAvatarDto {}
