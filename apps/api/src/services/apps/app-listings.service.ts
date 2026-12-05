import { type Database, schema } from '@ghost/db';
import { APP_LISTING_LIMITS, type AppCategory } from '@ghost/permissions';
import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';

import { DATABASE } from '../../database/database.module.js';
import { missingListingFields } from '../../lib/apps/app-listing.js';
import { AppListingIncompleteError } from '../../lib/apps/apps.errors.js';
import { manageableApp } from '../../lib/apps/manageable-app.js';
import type { Executor } from '../../lib/db/executor.js';
import { isoTimestamp } from '../../lib/db/sql.js';
import type {
  AppListingDTO,
  AppListingScreenshotDTO,
  UpdateAppListingDTO,
} from '../../resources/apps/dto/app-listing.dto.js';

/** What an app shows on the marketplace, and whether it is shown. */
@Injectable()
export class AppListingsService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async get(userId: string, slug: string): Promise<AppListingDTO> {
    const app = await manageableApp(this.db, userId, slug);
    await this.ensureDraft(this.db, app);
    return this.one(this.db, app.id);
  }

  async update(
    userId: string,
    slug: string,
    body: UpdateAppListingDTO,
  ): Promise<AppListingDTO> {
    const app = await manageableApp(this.db, userId, slug);
    return this.db.transaction(async (tx) => {
      await this.ensureDraft(tx, app);
      const current = await this.locked(tx, app.id);
      const changes = Object.fromEntries(
        Object.entries(body).filter(([, value]) => value !== undefined),
      );
      const next = { ...current, ...changes };
      if (current.listedAt) {
        const missing = missingListingFields(next, current.logoUrl);
        if (missing.length > 0) throw new AppListingIncompleteError(missing);
      }
      if (Object.keys(changes).length > 0)
        await tx
          .update(schema.appListing)
          .set(changes)
          .where(eq(schema.appListing.appId, app.id));
      return this.one(tx, app.id);
    });
  }

  async list(userId: string, slug: string): Promise<AppListingDTO> {
    const app = await manageableApp(this.db, userId, slug);
    return this.db.transaction(async (tx) => {
      await this.ensureDraft(tx, app);
      const current = await this.locked(tx, app.id);
      const missing = missingListingFields(current, current.logoUrl);
      if (missing.length > 0) throw new AppListingIncompleteError(missing);
      await tx
        .update(schema.appListing)
        .set({
          listedAt: sql`coalesce(${schema.appListing.listedAt}, now())`,
          firstListedAt: sql`coalesce(${schema.appListing.firstListedAt}, now())`,
        })
        .where(eq(schema.appListing.appId, app.id));
      return this.one(tx, app.id);
    });
  }

  async unlist(userId: string, slug: string): Promise<AppListingDTO> {
    const app = await manageableApp(this.db, userId, slug);
    return this.db.transaction(async (tx) => {
      await this.ensureDraft(tx, app);
      await tx
        .update(schema.appListing)
        .set({ listedAt: null })
        .where(eq(schema.appListing.appId, app.id));
      return this.one(tx, app.id);
    });
  }

  /** The first read or write makes the draft, its short description taken from the app's own. */
  private async ensureDraft(
    db: Executor,
    app: { id: string; description: string | null },
  ) {
    await db
      .insert(schema.appListing)
      .values({
        appId: app.id,
        shortDescription:
          app.description?.slice(0, APP_LISTING_LIMITS.shortDescription) ??
          null,
      })
      .onConflictDoNothing();
  }

  /** The draft and the app's logo, locked until the transaction ends so listing and logo removal cannot race. */
  private async locked(tx: Executor, appId: string) {
    const [listing] = await tx
      .select({
        shortDescription: schema.appListing.shortDescription,
        longDescription: schema.appListing.longDescription,
        privacyPolicyUrl: schema.appListing.privacyPolicyUrl,
        supportUrl: schema.appListing.supportUrl,
        listedAt: schema.appListing.listedAt,
      })
      .from(schema.appListing)
      .where(eq(schema.appListing.appId, appId))
      .for('update');
    const [{ logoUrl }] = await tx
      .select({ logoUrl: schema.app.logoUrl })
      .from(schema.app)
      .where(eq(schema.app.id, appId));
    return { ...listing, logoUrl };
  }

  private async one(db: Executor, appId: string): Promise<AppListingDTO> {
    const [listing] = await db
      .select({
        shortDescription: schema.appListing.shortDescription,
        longDescription: schema.appListing.longDescription,
        privacyPolicyUrl: schema.appListing.privacyPolicyUrl,
        supportUrl: schema.appListing.supportUrl,
        termsUrl: schema.appListing.termsUrl,
        categories: sql<AppCategory[]>`${schema.appListing.categories}`,
        listedAt: sql<
          string | null
        >`${isoTimestamp(schema.appListing.listedAt)}`,
        logoUrl: schema.app.logoUrl,
        screenshots: sql<
          AppListingScreenshotDTO[]
        >`coalesce((select json_agg(json_build_object('id', ${schema.appListingScreenshot.id}, 'url', ${schema.appListingScreenshot.url}) order by ${schema.appListingScreenshot.position}) from ${schema.appListingScreenshot} where ${schema.appListingScreenshot.appId} = ${schema.appListing.appId}), '[]'::json)`,
      })
      .from(schema.appListing)
      .innerJoin(schema.app, eq(schema.app.id, schema.appListing.appId))
      .where(eq(schema.appListing.appId, appId));
    const { logoUrl, ...rest } = listing;
    return { ...rest, missing: missingListingFields(rest, logoUrl) };
  }
}
