import { type Database, schema } from '@ghost/db';
import { APP_LISTING_LIMITS, type AppCategory } from '@ghost/permissions';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, ilike, isNotNull, isNull, or, sql } from 'drizzle-orm';

import { DATABASE } from '../../database/database.module.js';
import { missingListingFields } from '../../lib/apps/app-listing.js';
import {
  AppListingIncompleteError,
  ScreenshotNotFoundError,
  ScreenshotOrderError,
  TooManyScreenshotsError,
} from '../../lib/apps/apps.errors.js';
import { appOwner } from '../../lib/apps/app-owner.js';
import { manageableApp } from '../../lib/apps/manageable-app.js';
import type { Executor } from '../../lib/db/executor.js';
import { keyset } from '../../lib/db/keyset.js';
import { escapeLike, isoTimestamp } from '../../lib/db/sql.js';
import type {
  AppListingDTO,
  AppListingScreenshotDTO,
  ListMarketplaceAppsQueryDTO,
  ListMarketplaceAppsResponseDTO,
  PublicAppListingDTO,
  UpdateAppListingDTO,
} from '../../resources/apps/dto/app-listing.dto.js';
import { AvatarStorageService } from '../avatars/avatar-storage.service.js';

const MARKETPLACE_PAGE_SIZE = 24;

/** What an app shows on the marketplace, and whether it is shown. */
@Injectable()
export class AppListingsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly avatars: AvatarStorageService,
  ) {}

  /** The listing as anyone sees it; null unless the app is listed. */
  async publicListing(appId: string): Promise<PublicAppListingDTO | null> {
    const [listing] = await this.db
      .select({
        // The app_listing_complete check guarantees these four once listed, and the query selects only listed rows.
        shortDescription: sql<string>`${schema.appListing.shortDescription}`,
        longDescription: sql<string>`${schema.appListing.longDescription}`,
        privacyPolicyUrl: sql<string>`${schema.appListing.privacyPolicyUrl}`,
        supportUrl: sql<string>`${schema.appListing.supportUrl}`,
        termsUrl: schema.appListing.termsUrl,
        categories: sql<AppCategory[]>`${schema.appListing.categories}`,
        screenshots: this.screenshotsOf(),
      })
      .from(schema.appListing)
      // The join makes drizzle qualify the columns the screenshots subquery correlates on.
      .innerJoin(schema.app, eq(schema.app.id, schema.appListing.appId))
      .where(
        and(
          eq(schema.appListing.appId, appId),
          isNotNull(schema.appListing.listedAt),
        ),
      );
    return listing ?? null;
  }

  async marketplace({
    q,
    category,
    cursor,
  }: ListMarketplaceAppsQueryDTO): Promise<ListMarketplaceAppsResponseDTO> {
    const list = keyset({
      cursor,
      limit: MARKETPLACE_PAGE_SIZE,
      keys: {
        firstListedAt: schema.appListing.firstListedAt,
        appId: schema.appListing.appId,
      },
    });
    const pattern = q && `%${escapeLike(q)}%`;
    const rows = await this.db
      .select({
        slug: schema.app.slug,
        name: schema.app.name,
        logoUrl: sql<string>`${schema.app.logoUrl}`,
        shortDescription: sql<string>`${schema.appListing.shortDescription}`,
        categories: sql<AppCategory[]>`${schema.appListing.categories}`,
        owner: appOwner,
        firstListedAt: schema.appListing.firstListedAt,
        appId: schema.appListing.appId,
      })
      .from(schema.appListing)
      .innerJoin(schema.app, eq(schema.app.id, schema.appListing.appId))
      .leftJoin(schema.user, eq(schema.user.id, schema.app.ownerUserId))
      .leftJoin(
        schema.organization,
        eq(schema.organization.id, schema.app.ownerOrganizationId),
      )
      .where(
        and(
          isNotNull(schema.appListing.listedAt),
          isNull(schema.app.deletedAt),
          pattern
            ? or(
                ilike(schema.app.name, pattern),
                ilike(schema.appListing.shortDescription, pattern),
              )
            : undefined,
          category
            ? sql`${schema.appListing.categories} @> ARRAY[${category}]::text[]`
            : undefined,
          list.where,
        ),
      )
      .orderBy(...list.orderBy)
      .limit(list.limit);
    const { page, nextCursor } = list.page(rows);
    return {
      apps: page.map((row) => ({
        slug: row.slug,
        name: row.name,
        logoUrl: row.logoUrl,
        shortDescription: row.shortDescription,
        categories: row.categories,
        owner: row.owner,
      })),
      nextCursor,
    };
  }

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

  async addScreenshot(
    userId: string,
    slug: string,
    contentType: string,
    body: Buffer | undefined,
  ): Promise<AppListingDTO> {
    const app = await manageableApp(this.db, userId, slug);
    return this.db.transaction(async (tx) => {
      await this.ensureDraft(tx, app);
      await this.locked(tx, app.id);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.appListingScreenshot)
        .where(eq(schema.appListingScreenshot.appId, app.id));
      if (count >= APP_LISTING_LIMITS.screenshots)
        throw new TooManyScreenshotsError();
      const [{ id }] = await tx
        .insert(schema.appListingScreenshot)
        .values({ appId: app.id, position: count, url: '' })
        .returning({ id: schema.appListingScreenshot.id });
      // Each screenshot is its own avatar owner, so storing one never deletes the logo or another screenshot.
      const { url } = await this.avatars.store({
        ownerId: id,
        contentType,
        body,
      });
      await tx
        .update(schema.appListingScreenshot)
        .set({ url })
        .where(eq(schema.appListingScreenshot.id, id));
      return this.one(tx, app.id);
    });
  }

  async removeScreenshot(
    userId: string,
    slug: string,
    screenshotId: string,
  ): Promise<void> {
    const app = await manageableApp(this.db, userId, slug);
    await this.db.transaction(async (tx) => {
      await this.ensureDraft(tx, app);
      await this.locked(tx, app.id);
      const removed = await tx
        .delete(schema.appListingScreenshot)
        .where(
          and(
            eq(schema.appListingScreenshot.id, screenshotId),
            eq(schema.appListingScreenshot.appId, app.id),
          ),
        )
        .returning({ id: schema.appListingScreenshot.id });
      if (removed.length === 0) throw new ScreenshotNotFoundError();
      await this.place(tx, app.id, await this.screenshotIds(tx, app.id));
    });
    await this.avatars.remove(screenshotId);
  }

  async reorderScreenshots(
    userId: string,
    slug: string,
    ids: string[],
  ): Promise<AppListingDTO> {
    const app = await manageableApp(this.db, userId, slug);
    return this.db.transaction(async (tx) => {
      await this.ensureDraft(tx, app);
      await this.locked(tx, app.id);
      const current = await this.screenshotIds(tx, app.id);
      if (
        ids.length !== current.length ||
        new Set(ids).size !== ids.length ||
        !ids.every((id) => current.includes(id))
      )
        throw new ScreenshotOrderError();
      await this.place(tx, app.id, ids);
      return this.one(tx, app.id);
    });
  }

  private async screenshotIds(tx: Executor, appId: string) {
    const rows = await tx
      .select({ id: schema.appListingScreenshot.id })
      .from(schema.appListingScreenshot)
      .where(eq(schema.appListingScreenshot.appId, appId))
      .orderBy(asc(schema.appListingScreenshot.position));
    return rows.map((row) => row.id);
  }

  /** The unique (app, position) index is checked per row, so rows first move to a negative range that no final position can hit. */
  private async place(tx: Executor, appId: string, ids: string[]) {
    await tx
      .update(schema.appListingScreenshot)
      .set({ position: sql`-(${schema.appListingScreenshot.position} + 1)` })
      .where(eq(schema.appListingScreenshot.appId, appId));
    for (const [position, id] of ids.entries())
      await tx
        .update(schema.appListingScreenshot)
        .set({ position })
        .where(eq(schema.appListingScreenshot.id, id));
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

  /** The app row and the draft, locked until the transaction ends so listing and logo removal serialize even before a draft row exists. */
  private async locked(tx: Executor, appId: string) {
    const [{ logoUrl }] = await tx
      .select({ logoUrl: schema.app.logoUrl })
      .from(schema.app)
      .where(eq(schema.app.id, appId))
      .for('update');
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
    return { ...listing, logoUrl };
  }

  private screenshotsOf() {
    return sql<
      AppListingScreenshotDTO[]
    >`coalesce((select json_agg(json_build_object('id', ${schema.appListingScreenshot.id}, 'url', ${schema.appListingScreenshot.url}) order by ${schema.appListingScreenshot.position}) from ${schema.appListingScreenshot} where ${schema.appListingScreenshot.appId} = ${schema.appListing.appId}), '[]'::json)`;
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
        screenshots: this.screenshotsOf(),
      })
      .from(schema.appListing)
      .innerJoin(schema.app, eq(schema.app.id, schema.appListing.appId))
      .where(eq(schema.appListing.appId, appId));
    const { logoUrl, ...rest } = listing;
    return { ...rest, missing: missingListingFields(rest, logoUrl) };
  }
}
