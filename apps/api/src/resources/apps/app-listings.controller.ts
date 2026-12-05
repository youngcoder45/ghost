import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Put,
  Session,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { UserSession } from '@thallesp/nestjs-better-auth';

import { CookieOnly } from '../../auth/api-key-auth.guard.js';
import { ErrorResponseDTO } from '../../domain/http.js';
import { AppListingsService } from '../../services/apps/app-listings.service.js';
import { AppListingDTO, UpdateAppListingDTO } from './dto/app-listing.dto.js';

@ApiTags('Apps')
@CookieOnly()
@Controller('apps/:slug/listing')
export class AppListingsController {
  constructor(private readonly listings: AppListingsService) {}

  @Get()
  @ApiOperation({
    summary: "An app's marketplace listing, as its owner sees it",
    description:
      'The draft is created on first read, with the short description taken from the first 120 characters of the app description.',
  })
  @ApiOkResponse({ type: AppListingDTO })
  @ApiForbiddenResponse({ type: ErrorResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  get(@Session() session: UserSession, @Param('slug') slug: string) {
    return this.listings.get(session.user.id, slug);
  }

  @Put()
  @ApiOperation({
    summary: "Change an app's marketplace listing",
    description:
      'A listed app cannot lose a required field: the change is refused with the missing fields.',
  })
  @ApiOkResponse({ type: AppListingDTO })
  @ApiBadRequestResponse({ type: ErrorResponseDTO })
  @ApiForbiddenResponse({ type: ErrorResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  @ApiUnprocessableEntityResponse({ type: ErrorResponseDTO })
  update(
    @Session() session: UserSession,
    @Param('slug') slug: string,
    @Body() body: UpdateAppListingDTO,
  ) {
    return this.listings.update(session.user.id, slug, body);
  }

  @Put('listed')
  @ApiOperation({
    summary: 'List the app on the marketplace',
    description:
      'Refused with `APP_LISTING_INCOMPLETE` and the missing fields until the logo and every required field are set.',
  })
  @ApiOkResponse({ type: AppListingDTO })
  @ApiForbiddenResponse({ type: ErrorResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  @ApiUnprocessableEntityResponse({ type: ErrorResponseDTO })
  list(@Session() session: UserSession, @Param('slug') slug: string) {
    return this.listings.list(session.user.id, slug);
  }

  @Delete('listed')
  @ApiOperation({
    summary: 'Take the app off the marketplace',
    description: 'The draft stays, and so does the date it was first listed.',
  })
  @ApiOkResponse({ type: AppListingDTO })
  @ApiForbiddenResponse({ type: ErrorResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  unlist(@Session() session: UserSession, @Param('slug') slug: string) {
    return this.listings.unlist(session.user.id, slug);
  }
}
