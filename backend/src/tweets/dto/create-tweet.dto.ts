import { Transform } from 'class-transformer';
import {
  IsString,
  registerDecorator,
  ValidationOptions,
} from 'class-validator';

export const TWEET_MAX_LENGTH = 280;

/** Length in Unicode code points (not UTF-16 units), so an emoji counts as one character. */
// Spreading is intentional: code points, not grapheme clusters, are what S13 counts.
// oxlint-disable-next-line typescript/no-misused-spread
export const codePointLength = (value: string): number => [...value].length;

function IsCodePointLength(
  min: number,
  max: number,
  options?: ValidationOptions,
) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isCodePointLength',
      target: object.constructor,
      propertyName,
      constraints: [min, max],
      options,
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' &&
          codePointLength(value) >= min &&
          codePointLength(value) <= max,
        defaultMessage: () =>
          `${propertyName} must be between ${min} and ${max} characters long`,
      },
    });
  };
}

export class CreateTweetDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsCodePointLength(1, TWEET_MAX_LENGTH)
  content!: string;
}
