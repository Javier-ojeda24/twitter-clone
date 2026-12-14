import { IsString, Length } from 'class-validator';

export class LoginDto {
  /** Email or username, matched case-insensitively. */
  @IsString()
  @Length(1, 254)
  identifier: string;

  @IsString()
  @Length(1, 128)
  password: string;
}
