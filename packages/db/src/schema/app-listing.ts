import { createId } from "@paralleldrive/cuid2";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { app } from "./apps.js";

/** What an app shows on the marketplace. It is listed while `listedAt` is set, and `firstListedAt` keeps the first time so a relist does not reorder the marketplace. */
export const appListing = pgTable(
  "app_listing",
  {
    appId: text()
      .primaryKey()
      .references(() => app.id, { onDelete: "cascade" }),
    shortDescription: text(),
    longDescription: text(),
    privacyPolicyUrl: text(),
    supportUrl: text(),
    termsUrl: text(),
    categories: text().array().notNull().default(sql`'{}'`),
    listedAt: timestamp({ withTimezone: true }),
    firstListedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdateFn(() => new Date()),
  },
  (t) => [
    check(
      "app_listing_complete",
      sql`${t.listedAt} is null or (${t.shortDescription} is not null and ${t.longDescription} is not null and ${t.privacyPolicyUrl} is not null and ${t.supportUrl} is not null)`,
    ),
    check(
      "app_listing_first_listed",
      sql`${t.listedAt} is null or ${t.firstListedAt} is not null`,
    ),
    index("app_listing_marketplace_idx")
      .on(t.firstListedAt.desc(), t.appId.desc())
      .where(sql`${t.listedAt} is not null`),
  ],
);

export const appListingScreenshot = pgTable(
  "app_listing_screenshot",
  {
    id: text()
      .primaryKey()
      .$defaultFn(() => `als_${createId()}`),
    appId: text()
      .notNull()
      .references(() => app.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    url: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("app_listing_screenshot_app_position_idx").on(
      t.appId,
      t.position,
    ),
  ],
);
