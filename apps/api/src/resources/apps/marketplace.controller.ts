import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { Anonymous } from '../../auth/api-key-auth.guard.js';
import { ErrorResponseDTO } from '../../domain/http.js';
import { AppListingsService } from '../../services/apps/app-listings.service.js';
import {
  ListMarketplaceAppsQueryDTO,
  ListMarketplaceAppsResponseDTO,
} from './dto/app-listing.dto.js';

@ApiTags('Apps')
@Controller('marketplace/apps')
export class MarketplaceController {
  constructor(private readonly listings: AppListingsService) {}

  @Get()
  @Anonymous()
  @ApiOperation({ summary: 'Apps listed on the marketplace' })
  @ApiOkResponse({ type: ListMarketplaceAppsResponseDTO })
  @ApiBadRequestResponse({ type: ErrorResponseDTO })
  list(@Query() query: ListMarketplaceAppsQueryDTO) {
    return this.listings.marketplace(query);
  }
}
