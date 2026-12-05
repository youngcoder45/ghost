import { schema } from '@ghost/db';
import { sql } from 'drizzle-orm';

import type { AppOwnerDTO } from '../../resources/apps/dto/app-owner.dto.js';

/** Needs `user` joined on the owning user and `organization` on the owning organization. */
export const appOwner = sql<AppOwnerDTO>`json_build_object('login', coalesce(${schema.organization.slug}, ${schema.user.username}), 'type', case when ${schema.app.ownerOrganizationId} is null then 'user' else 'organization' end)`;
