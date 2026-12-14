import { IsString, Length, MaxLength, ValidateIf } from 'class-validator';

/** Both fields are optional, but when present they must be valid (null is rejected). */
export class UpdateProfileDto {
  @ValidateIf((_o, value: unknown) => value !== undefined)
  @IsString()
  @Length(1, 50)
  name?: string;

  @ValidateIf((_o, value: unknown) => value !== undefined)
  @IsString()
  @MaxLength(160)
  bio?: string;
}
