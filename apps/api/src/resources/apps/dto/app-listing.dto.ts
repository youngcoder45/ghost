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
  isURL,
  Matches,
  MaxLength,
  ValidateBy,
  ValidateIf,
} from 'class-validator';

import { AppOwnerDTO } from './app-owner.dto.js';

export const MAX_URL_LENGTH = 2048;
const MAX_MARKETPLACE_SEARCH_LENGTH = 100;
const HTTPS_ONLY = { protocols: ['https'], require_protocol: true };
const MAILTO = /^mailto:[^\s@]+@[^\s@]+$/;
const HAS_CONTENT = /\S/;

const IsSupportContact = () =>
  ValidateBy({
    name: 'isSupportContact',
    validator: {
      validate: (value: unknown) =>
        typeof value === 'string' &&
        (MAILTO.test(value) || isURL(value, HTTPS_ONLY)),
      defaultMessage: () =>
        '$property must be an https URL or a mailto: address',
    },
  });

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
  @Matches(HAS_CONTENT)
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
  @Matches(HAS_CONTENT)
  @MaxLength(APP_LISTING_LIMITS.longDescription)
  longDescription?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'An `https:` URL.',
  })
  @IsOptional()
  @IsUrl(HTTPS_ONLY)
  @Matches(HAS_CONTENT)
  @MaxLength(MAX_URL_LENGTH)
  privacyPolicyUrl?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'An `https:` URL or a `mailto:` address.',
  })
  @IsOptional()
  @IsSupportContact()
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

export class PublicAppListingDTO {
  @ApiProperty()
  shortDescription: string;

  @ApiProperty({ description: 'Markdown.' })
  longDescription: string;

  @ApiProperty()
  privacyPolicyUrl: string;

  @ApiProperty()
  supportUrl: string;

  @ApiProperty({ type: String, nullable: true })
  termsUrl: string | null;

  @ApiProperty({ enum: APP_CATEGORIES, isArray: true })
  categories: AppCategory[];

  @ApiProperty({
    type: [AppListingScreenshotDTO],
    description: 'In display order.',
  })
  screenshots: AppListingScreenshotDTO[];
}

export class MarketplaceAppDTO {
  @ApiProperty()
  slug: string;

  @ApiProperty()
  name: string;

  @ApiProperty()
  logoUrl: string;

  @ApiProperty()
  shortDescription: string;

  @ApiProperty({ enum: APP_CATEGORIES, isArray: true })
  categories: AppCategory[];

  @ApiProperty({ type: AppOwnerDTO })
  owner: AppOwnerDTO;
}

export class ListMarketplaceAppsQueryDTO {
  @ApiPropertyOptional({
    maxLength: MAX_MARKETPLACE_SEARCH_LENGTH,
    description: 'Matches the name or short description, ignoring case.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_MARKETPLACE_SEARCH_LENGTH)
  q?: string;

  @ApiPropertyOptional({ enum: APP_CATEGORIES })
  @IsOptional()
  @IsIn(APP_CATEGORIES)
  category?: AppCategory;

  @ApiPropertyOptional({
    description:
      'Opaque cursor returned as `nextCursor` by the previous page. Omit for the first page.',
  })
  @IsOptional()
  @IsString()
  cursor?: string;
}

export class ListMarketplaceAppsResponseDTO {
  @ApiProperty({
    type: [MarketplaceAppDTO],
    description: 'Most recently first listed first.',
  })
  apps: MarketplaceAppDTO[];

  @ApiProperty({ type: String, nullable: true })
  nextCursor: string | null;
}
