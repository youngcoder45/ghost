import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_LISTING_LIMITS } from '@ghost/permissions';
import express from 'express';

import { AvatarsModule } from '../../avatars/avatars.module.js';
import {
  AVATAR_CONTENT_TYPES,
  AVATAR_MAX_BYTES,
} from '../../lib/avatars/avatar.constants.js';
import { WebhooksModule } from '../webhooks/webhooks.module.js';
import { AppClientsService } from '../../services/apps/app-clients.service.js';
import { AppListingsService } from '../../services/apps/app-listings.service.js';
import { AppListingScreenshotsController } from './app-listing-screenshots.controller.js';
import { AppListingsController } from './app-listings.controller.js';
import { AppsController } from './apps.controller.js';
import { AppsService } from './apps.service.js';
import { MarketplaceController } from './marketplace.controller.js';
import { OrganizationAppsController } from './organization-apps.controller.js';
import { PublicAppsController } from './public-apps.controller.js';

@Module({
  imports: [AvatarsModule, WebhooksModule],
  controllers: [
    AppsController,
    AppListingsController,
    AppListingScreenshotsController,
    PublicAppsController,
    MarketplaceController,
    OrganizationAppsController,
  ],
  providers: [AppsService, AppClientsService, AppListingsService],
})
export class AppsModule implements NestModule {
  // Logo and screenshot uploads arrive as raw image bytes, the way avatars do.
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(
        express.raw({
          type: Object.keys(AVATAR_CONTENT_TYPES),
          limit: AVATAR_MAX_BYTES,
        }),
      )
      .forRoutes(AppsController)
      .apply(
        express.raw({
          type: Object.keys(AVATAR_CONTENT_TYPES),
          limit: APP_LISTING_LIMITS.screenshotBytes,
        }),
      )
      .forRoutes(AppListingScreenshotsController);
  }
}
