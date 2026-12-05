import {
  Body,
  Controller,
  Delete,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Req,
  Session,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import type { Request } from 'express';

import { CookieOnly } from '../../auth/api-key-auth.guard.js';
import { ErrorResponseDTO } from '../../domain/http.js';
import { AppListingsService } from '../../services/apps/app-listings.service.js';
import { AppListingDTO, ReorderScreenshotsDTO } from './dto/app-listing.dto.js';

@ApiTags('Apps')
@CookieOnly()
@Controller('apps/:slug/listing/screenshots')
export class AppListingScreenshotsController {
  constructor(private readonly listings: AppListingsService) {}

  @Post()
  @ApiOperation({
    summary: 'Add a screenshot to the listing',
    description:
      'Takes the raw image bytes, PNG or JPEG, up to 5 MB. It goes last; a listing holds at most 5.',
  })
  @ApiConsumes('image/png', 'image/jpeg')
  @ApiBody({ schema: { type: 'string', format: 'binary' } })
  @ApiCreatedResponse({ type: AppListingDTO })
  @ApiBadRequestResponse({ type: ErrorResponseDTO })
  @ApiForbiddenResponse({ type: ErrorResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  @ApiUnsupportedMediaTypeResponse({ type: ErrorResponseDTO })
  @ApiUnprocessableEntityResponse({ type: ErrorResponseDTO })
  add(
    @Session() session: UserSession,
    @Param('slug') slug: string,
    @Headers('content-type') contentType: string,
    @Req() request: Request,
  ) {
    return this.listings.addScreenshot(
      session.user.id,
      slug,
      contentType ?? '',
      Buffer.isBuffer(request.body) ? request.body : undefined,
    );
  }

  @Put('order')
  @ApiOperation({
    summary: 'Reorder the screenshots',
    description:
      "The ids must be exactly the listing's current screenshots, each once.",
  })
  @ApiOkResponse({ type: AppListingDTO })
  @ApiBadRequestResponse({ type: ErrorResponseDTO })
  @ApiForbiddenResponse({ type: ErrorResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  reorder(
    @Session() session: UserSession,
    @Param('slug') slug: string,
    @Body() body: ReorderScreenshotsDTO,
  ) {
    return this.listings.reorderScreenshots(session.user.id, slug, body.ids);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove a screenshot' })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({ type: ErrorResponseDTO })
  @ApiNotFoundResponse({ type: ErrorResponseDTO })
  remove(
    @Session() session: UserSession,
    @Param('slug') slug: string,
    @Param('id') id: string,
  ) {
    return this.listings.removeScreenshot(session.user.id, slug, id);
  }
}
