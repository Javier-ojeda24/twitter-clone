import { Transform } from 'class-transformer';
import { IsEmail, IsString, Length, Matches } from 'class-validator';

export class RegisterDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  email: string;

  @IsString()
  @Length(3, 20)
  @Matches(/^[A-Za-z0-9_]+$/, {
    message: 'username must contain only letters, numbers and underscores',
  })
  username: string;

  @IsString()
  @Length(1, 50)
  name: string;

  @IsString()
  @Length(8, 128)
  password: string;
}
