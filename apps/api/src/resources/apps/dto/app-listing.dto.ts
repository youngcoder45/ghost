import {
  APP_CATEGORIES,
  APP_LISTING_LIMITS,
  type AppCategory,
} from '@ghost/permissions';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

const MAX_URL_LENGTH = 2048;
const HTTPS_ONLY = { protocols: ['https'], require_protocol: true };
const SUPPORT_URL = /^(https:\/\/\S+|mailto:[^\s@]+@[^\s@]+)$/;

export class AppListingScreenshotDTO {
  @ApiProperty({ example: 'als_abc123' })
  id: string;

  @ApiProperty()
  url: string;
}

export class AppListingDTO {
  @ApiProperty({ type: String, nullable: true })
  shortDescription: string | null;

  @ApiProperty({ type: String, nullable: true })
  longDescription: string | null;

  @ApiProperty({ type: String, nullable: true })
  privacyPolicyUrl: string | null;

  @ApiProperty({ type: String, nullable: true })
  supportUrl: string | null;

  @ApiProperty({ type: String, nullable: true })
  termsUrl: string | null;

  @ApiProperty({ enum: APP_CATEGORIES, isArray: true })
  categories: AppCategory[];

  @ApiProperty({
    type: [AppListingScreenshotDTO],
    description: 'In display order.',
  })
  screenshots: AppListingScreenshotDTO[];

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'When the app was listed; null while it is a draft.',
  })
  listedAt: string | null;

  @ApiProperty({
    type: [String],
    description:
      'The fields still blocking listing, `logo` among them. Empty once the app can be listed.',
    example: ['logo', 'longDescription'],
  })
  missing: string[];
}

export class UpdateAppListingDTO {
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: APP_LISTING_LIMITS.shortDescription,
  })
  @IsOptional()
  @IsString()
  @MaxLength(APP_LISTING_LIMITS.shortDescription)
  shortDescription?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: APP_LISTING_LIMITS.longDescription,
    description: 'Markdown.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(APP_LISTING_LIMITS.longDescription)
  longDescription?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'An `https:` URL.',
  })
  @IsOptional()
  @IsUrl(HTTPS_ONLY)
  @MaxLength(MAX_URL_LENGTH)
  privacyPolicyUrl?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'An `https:` URL or a `mailto:` address.',
  })
  @IsOptional()
  @Matches(SUPPORT_URL)
  @MaxLength(MAX_URL_LENGTH)
  supportUrl?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'An `https:` URL.',
  })
  @IsOptional()
  @IsUrl(HTTPS_ONLY)
  @MaxLength(MAX_URL_LENGTH)
  termsUrl?: string | null;

  @ApiPropertyOptional({
    enum: APP_CATEGORIES,
    isArray: true,
    maxItems: APP_LISTING_LIMITS.categories,
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(APP_LISTING_LIMITS.categories)
  @ArrayUnique()
  @IsIn(APP_CATEGORIES, { each: true })
  categories?: AppCategory[];
}

export class ReorderScreenshotsDTO {
  @ApiProperty({
    type: [String],
    description:
      'Every screenshot id of the listing, once, in the new display order.',
  })
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(APP_LISTING_LIMITS.screenshots)
  ids: string[];
}
