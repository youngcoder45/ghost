import { type Database, schema } from '@ghost/db';
import { and, eq, isNull, sql } from 'drizzle-orm';

import { administeredOrganization } from '../organizations/administered-organization.js';
import { AppNotFoundError } from './apps.errors.js';

/** A live app the user owns, or one of an organization they administer. Someone else's personal app is a 404, as GitHub hides it. */
export async function manageableApp(
  db: Pick<Database, 'select'>,
  userId: string,
  slug: string,
) {
  const [app] = await db
    .select({
      id: schema.app.id,
      botUserId: schema.app.botUserId,
      ownerUserId: schema.app.ownerUserId,
      organization: schema.organization.slug,
      description: schema.app.description,
      permissions: schema.app.permissions,
      events: schema.app.events,
      requestOauthOnInstall: schema.app.requestOauthOnInstall,
      callbackUrls: sql<
        string[]
      >`coalesce(${schema.oauthClient.redirectUris}, '{}'::text[])`,
    })
    .from(schema.app)
    .leftJoin(
      schema.organization,
      eq(schema.organization.id, schema.app.ownerOrganizationId),
    )
    .leftJoin(
      schema.oauthClient,
      eq(schema.oauthClient.clientId, schema.app.oauthClientId),
    )
    .where(and(eq(schema.app.slug, slug), isNull(schema.app.deletedAt)));
  if (!app) throw new AppNotFoundError();
  if (app.organization)
    await administeredOrganization(db, app.organization, userId);
  else if (app.ownerUserId !== userId) throw new AppNotFoundError();
  return app;
}
