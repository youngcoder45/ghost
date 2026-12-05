import { apiKey } from '@better-auth/api-key';
import { tryGetCurrentAuthEndpointContext } from '@better-auth/core/context';
import { oauthProvider } from '@better-auth/oauth-provider';
import { passkey } from '@better-auth/passkey';
import { type Database, schema } from '@ghost/db';
import { ac, ORGANIZATION_SLUG_PATTERN, roles } from '@ghost/permissions';
import {
  type BetterAuthOptions,
  betterAuth,
  type DBAdapter,
} from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from 'better-auth/api';
import {
  deviceAuthorization,
  jwt,
  organization,
  twoFactor,
  username,
} from 'better-auth/plugins';
import { and, eq, inArray, sql } from 'drizzle-orm';

import { deleteApps } from './apps/delete-apps.js';
import { callbackMatches } from './github/callback.js';
import {
  findOauthApp,
  keyOauthClientId,
  oauthAppOrganization,
} from './github/oauth-apps.js';
import { ACCESS_TOKEN_EXPIRES_IN } from './github/refresh-tokens.js';
import { KNOWN_SCOPES, NO_SCOPE } from './github/scopes.js';

export type AuthConfig = {
  secret: string;
  baseURL: string;
  trustedOrigins?: string[];
  /** Registrable domain to pin session cookies to, e.g. `.example.com`, when the web app and the API sit on sibling subdomains. Unset in local development, where both share `localhost`. */
  cookieDomain?: string;
  /** Set only when email verification is enabled (EMAIL_VERIFICATION_ENABLED); self-hosted instances without mail configured leave it unset. */
  sendVerificationEmail?: (data: {
    email: string;
    name?: string;
    url: string;
  }) => Promise<void>;
  /** Set whenever mail is configured; password reset needs no verification flag. */
  sendResetPassword?: (data: {
    email: string;
    name?: string;
    url: string;
  }) => Promise<void>;
  /** Set whenever mail is configured. Better Auth sends this to the address currently on the account, which is what makes a change reversible. */
  /** After an organization is gone: what it stored outside the database goes too, its OAuth apps' logos among it. */
  onOrganizationDeleted?: (
    organizationId: string,
    oauthClientIds: string[],
  ) => Promise<void>;
  sendOrganizationInvitation?: (data: {
    email: string;
    inviter: string;
    organization: string;
    role: string;
    url: string;
  }) => Promise<void>;
  sendChangeEmail?: (data: {
    email: string;
    name?: string;
    newEmail: string;
    url: string;
  }) => Promise<void>;
  /** Origin of the web app, which owns the verify and reset forms. */
  webAppUrl?: string;
  /** Set when a GitHub OAuth app is configured: people sign in and up with it, and imports read with its token. */
  github?: { clientId: string; clientSecret: string };
};

/** better-auth defaults `callbackURL` to `/`, which resolves against the API. Point relative callbacks at the web app instead, where the forms live. */
export function withWebCallback(url: string, webAppUrl?: string): string {
  if (!webAppUrl) return url;
  const parsed = new URL(url);
  const callback = parsed.searchParams.get('callbackURL') ?? '/';
  if (!/^https?:\/\//.test(callback)) {
    parsed.searchParams.set('callbackURL', new URL(callback, webAppUrl).href);
  }
  return parsed.href;
}

/** `Authorization: token|Bearer <key>`, the two schemes gh and other GitHub clients send. */
export const AUTHORIZATION_TOKEN = /^(?:token|bearer)\s+(\S+)$/i;

/** How recent a sign-in must be to create an access token from the browser. */
const KEY_REAUTH_WINDOW_MS = 15 * 60 * 1000;

/** Endpoints that take an address in the body and look a user up by it. */
const EMAIL_LOOKUP_PATHS = ['/sign-in/email', '/request-password-reset'];

/** Swaps an account's verified extra address for the `user.email` Better Auth knows (unverified ones must not let anyone sign in as the owner), and makes the organization slug check refuse a name a user or a route holds. */
function beforeAuthHooks(db: Database) {
  return createAuthMiddleware(async (ctx) => {
    if (ctx.path === '/organization/check-slug') {
      const body = ctx.body as { slug?: unknown } | undefined;
      await assertNameFree(db, body?.slug, 'organization');
      return;
    }

    // A key outlives the session and skips 2FA, so minting one from the browser needs a recent sign-in; server-side mints (OAuth apps, imports) carry no request.
    if (ctx.path === '/api-key/create' && ctx.request) {
      const session = await getSessionFromCtx(ctx);
      const age = session
        ? Date.now() - new Date(session.session.createdAt).getTime()
        : 0;
      if (age > KEY_REAUTH_WINDOW_MS) {
        throw APIError.from('FORBIDDEN', {
          message: 'Sign in again to create an access token',
          code: 'SESSION_NOT_FRESH',
        });
      }
      return;
    }

    if (ctx.path === '/change-email') {
      const body = ctx.body as { newEmail?: unknown } | undefined;
      const next =
        typeof body?.newEmail === 'string'
          ? body.newEmail.trim().toLowerCase()
          : null;
      if (!next) return;

      // Checked here as well as in the database hook, so a taken address is refused before a verification mail goes out.
      const session = await getSessionFromCtx(ctx);
      await assertEmailAvailable(db, next, session?.user.id ?? null);
      return;
    }

    if (!EMAIL_LOOKUP_PATHS.includes(ctx.path)) return;

    const body = ctx.body as { email?: unknown } | undefined;
    const input = typeof body?.email === 'string' ? body.email : null;
    if (!input) return;

    const [match] = await db
      .select({ email: schema.user.email })
      .from(schema.userEmail)
      .innerJoin(schema.user, eq(schema.user.id, schema.userEmail.userId))
      .where(
        and(
          eq(schema.userEmail.email, input.trim().toLowerCase()),
          eq(schema.userEmail.verified, true),
        ),
      )
      .limit(1);

    if (!match) return;

    return { context: { body: { ...body, email: match.email } } };
  });
}

/** Better Auth checks uniqueness against `user.email` alone, so without this a change-email could take an address another account verified as an extra. Claiming the account's own extra drops that row instead. */
async function assertEmailAvailable(
  db: Database,
  email: string,
  userId: string | null,
) {
  const taken = () =>
    APIError.from('UNPROCESSABLE_ENTITY', {
      message: 'That email address is already taken',
      code: 'EMAIL_ALREADY_TAKEN',
    });

  const [[primaryOwner], [extraOwner]] = await Promise.all([
    db
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(eq(sql`lower(${schema.user.email})`, email)),
    db
      .select({
        id: schema.userEmail.id,
        userId: schema.userEmail.userId,
        verified: schema.userEmail.verified,
      })
      .from(schema.userEmail)
      .where(eq(schema.userEmail.email, email)),
  ]);

  if (primaryOwner && primaryOwner.id !== userId) throw taken();
  if (!extraOwner) return null;
  if (extraOwner.userId !== userId) throw taken();

  if (!extraOwner.verified) {
    throw APIError.from('UNPROCESSABLE_ENTITY', {
      message: 'Confirm that address from the link sent to it first',
      code: 'EMAIL_NOT_VERIFIED',
    });
  }

  return extraOwner.id;
}

/** The web app's own top-level routes, and the API host's `/login` for GitHub's OAuth paths: an account under one of these names would have no profile to reach. */
const RESERVED_NAMES = new Set([
  'api',
  'auth',
  'changelog',
  'dashboard',
  'device',
  'login',
  'search',
  'settings',
  'apps',
]);

/** Why `name` cannot be taken as a username or an organization slug, with the code a client can act on, or null when it can. `/name/repo` resolves a name to a user or an organization, so the two must never share one. Case is ignored, as both are matched lowercase. */
async function nameConflict(
  db: Database,
  name: string,
  taking: 'username' | 'organization',
) {
  if (taking === 'organization' && !ORGANIZATION_SLUG_PATTERN.test(name)) {
    return {
      message: 'An organization name may hold only letters, digits, _ . and -',
      code: 'NAME_INVALID',
    };
  }
  const lowered = name.toLowerCase();
  if (RESERVED_NAMES.has(lowered)) {
    return { message: 'That name is reserved', code: 'NAME_ALREADY_TAKEN' };
  }

  const [taken] =
    taking === 'username'
      ? await db
          .select({ id: schema.organization.id })
          .from(schema.organization)
          .where(eq(sql`lower(${schema.organization.slug})`, lowered))
      : await db
          .select({ id: schema.user.id })
          .from(schema.user)
          .where(eq(sql`lower(${schema.user.username})`, lowered));
  if (!taken) return null;

  return {
    message:
      taking === 'username'
        ? 'An organization already uses that name'
        : 'A user already has that name',
    code: 'NAME_ALREADY_TAKEN',
  };
}

async function assertNameFree(
  db: Database,
  name: unknown,
  taking: 'username' | 'organization',
) {
  if (typeof name !== 'string') return;
  const conflict = await nameConflict(db, name, taking);
  if (!conflict) return;

  throw APIError.from('UNPROCESSABLE_ENTITY', conflict);
}

/** Better Auth's username availability check knows only users; an organization's slug or a route name is just as taken. */
function afterAuthHooks(db: Database) {
  return createAuthMiddleware(async (ctx) => {
    if (ctx.path !== '/is-username-available') return;

    const returned = ctx.context.returned as { available?: unknown } | null;
    const body = ctx.body as { username?: unknown } | undefined;
    if (returned?.available !== true || typeof body?.username !== 'string') {
      return;
    }
    if (await nameConflict(db, body.username, 'username')) {
      return ctx.json({ available: false });
    }
  });
}

/** A free username for someone signing up with GitHub. GitHub logins may hold hyphens and run 1 to 39 characters; Better Auth's username rules allow neither, and a hyphen is what keeps `ghost-importer` unclaimable. */
export async function usernameForGitHubLogin(db: Database, login: string) {
  const base = login
    .toLowerCase()
    .replaceAll('-', '_')
    .slice(0, 26)
    .padEnd(3, '_');
  for (let suffix = 0; ; suffix++) {
    const candidate = suffix ? `${base}${suffix}` : base;
    const [user] = await db
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(eq(sql`lower(${schema.user.username})`, candidate));
    if (!user && !(await nameConflict(db, candidate, 'username'))) {
      return candidate;
    }
  }
}

const isUsernameConflict = (error: unknown): boolean =>
  error instanceof Error &&
  (('constraint' in error && error.constraint === 'user_username_unique') ||
    isUsernameConflict(error.cause));

/** Two GitHub sign-ups can both find the same name free before either is inserted; the one whose insert loses takes the next free name instead of failing. */
export function retryGitHubUsernameConflicts(
  db: Database,
  adapter: DBAdapter,
): DBAdapter {
  const create: DBAdapter['create'] = async (args) => {
    try {
      return await adapter.create(args);
    } catch (error) {
      const taken = (args.data as { username?: unknown }).username;
      const signingUpWithGitHub =
        tryGetCurrentAuthEndpointContext()?.path?.startsWith('/callback/');
      if (
        args.model !== 'user' ||
        typeof taken !== 'string' ||
        !signingUpWithGitHub ||
        !isUsernameConflict(error)
      ) {
        throw error;
      }
      const username = await usernameForGitHubLogin(db, taken);
      return create({
        ...args,
        data: { ...args.data, username, displayUsername: username },
      });
    }
  };
  return { ...adapter, create };
}

/** Same check, then the write: the account's own extra row is dropped so the address is not held twice once it lands on `user.email`. */
async function claimEmailForAccount(
  db: Database,
  email: string,
  userId: string | null,
) {
  const extraId = await assertEmailAvailable(db, email, userId);
  if (!extraId) return;

  await db.delete(schema.userEmail).where(eq(schema.userEmail.id, extraId));
}

/** The only oauth-provider routes a browser reaches; everything else runs server-side through `auth.api`, behind GitHub's paths and Ghost's own API. */
const BROWSER_OAUTH_PATHS = new Set([
  '/oauth2/authorize',
  '/oauth2/consent',
  '/oauth2/continue',
]);

export function createAuth(db: Database, config: AuthConfig) {
  const consentPage = `${config.webAppUrl ?? ''}/login/oauth/authorize`;
  const jwtPlugin = jwt();
  const oauthPlugin = oauthProvider({
    loginPage: consentPage,
    consentPage,
    clientReference: () => oauthAppOrganization.getStore(),
    scopes: [...KNOWN_SCOPES, NO_SCOPE],
    validateRedirectUri: (uri, registered) =>
      registered.some((callback) => callbackMatches(callback, uri)),
  });
  return betterAuth({
    secret: config.secret,
    disabledPaths: [
      ...Object.values(jwtPlugin.endpoints),
      ...Object.values(oauthPlugin.endpoints),
    ]
      .map((endpoint) => endpoint.path)
      .filter((path) => !BROWSER_OAUTH_PATHS.has(path)),
    baseURL: config.baseURL,
    appName: 'Ghost',
    // Redis budgets in RateLimitModule count every caller; Better Auth's own in-memory limiter would be a second, unreported counter.
    rateLimit: { enabled: false },
    trustedOrigins: config.trustedOrigins ?? [],
    advanced: {
      ...(config.cookieDomain
        ? {
            crossSubDomainCookies: {
              enabled: true,
              domain: config.cookieDomain,
            },
          }
        : undefined),
      ...(process.env.RAILWAY_SERVICE_ID
        ? {
            ipAddress: {
              ipAddressHeaders: ['X-Real-IP'],
            },
          }
        : undefined),
    },

    database: (options: BetterAuthOptions) =>
      retryGitHubUsernameConflicts(
        db,
        drizzleAdapter(db, { provider: 'pg' })(options),
      ),
    socialProviders: config.github
      ? {
          github: {
            ...config.github,
            mapProfileToUser: async (profile) => {
              const username = await usernameForGitHubLogin(db, profile.login);
              return { username, displayUsername: username };
            },
          },
        }
      : undefined,
    account: {
      encryptOAuthTokens: true,
      // A GitHub address rarely matches the account it is linked to, and signing in with GitHub must never take over an account by its email.
      accountLinking: {
        allowDifferentEmails: true,
        disableImplicitLinking: true,
      },
    },
    hooks: { before: beforeAuthHooks(db), after: afterAuthHooks(db) },
    databaseHooks: {
      user: {
        create: {
          before: async (data) => {
            await assertNameFree(db, data.username, 'username');
          },
        },
        update: {
          before: async (data, context) => {
            await assertNameFree(db, data.username, 'username');

            const next =
              typeof data.email === 'string'
                ? data.email.trim().toLowerCase()
                : null;
            if (!next) return;

            await claimEmailForAccount(
              db,
              next,
              context?.context.session?.user.id ??
                (typeof data.id === 'string' ? data.id : null),
            );
          },
        },
      },
      session: {
        create: {
          // A bot acts only through its app's tokens; a session would let anyone holding one act as the bot.
          before: async (session) => {
            const [user] = await db
              .select({ kind: schema.user.kind })
              .from(schema.user)
              .where(eq(schema.user.id, session.userId));
            if (user?.kind === 'bot')
              throw APIError.from('FORBIDDEN', {
                code: 'BOT_USER_SESSION_NOT_ALLOWED',
                message: 'A bot cannot sign in',
              });
          },
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: Boolean(config.sendVerificationEmail),
      sendResetPassword: config.sendResetPassword
        ? async ({ user, url }) =>
            config.sendResetPassword!({
              email: user.email,
              name: user.name,
              url: withWebCallback(url, config.webAppUrl),
            })
        : undefined,
    },
    user: {
      // Declared so the adapter returns it; `input: false` keeps sign-up and update-user from setting it.
      additionalFields: {
        kind: { type: ['user', 'bot'], input: false, defaultValue: 'user' },
      },
      changeEmail: {
        enabled: true,
        // With no mail configured there is nobody to confirm with, and an unverified account would be stuck on its first address forever.
        updateEmailWithoutVerification: !config.sendChangeEmail,
        sendChangeEmailConfirmation: config.sendChangeEmail
          ? async ({ user, newEmail, url }) =>
              config.sendChangeEmail!({
                email: user.email,
                name: user.name,
                newEmail,
                url: withWebCallback(url, config.webAppUrl),
              })
          : undefined,
      },
    },
    emailVerification: config.sendVerificationEmail
      ? {
          sendOnSignUp: true,
          autoSignInAfterVerification: true,
          sendOnSignIn: true,
          sendVerificationEmail: async ({ user, url }) =>
            config.sendVerificationEmail!({
              email: user.email,
              name: user.name,
              url: withWebCallback(url, config.webAppUrl),
            }),
        }
      : undefined,
    plugins: [
      organization({
        ac,
        roles,
        creatorRole: 'owner',
        defaultRole: 'member',
        sendInvitationEmail: config.sendOrganizationInvitation
          ? async ({ id, email, role, organization, inviter }) =>
              config.sendOrganizationInvitation!({
                email,
                role,
                organization: organization.name,
                inviter: inviter.user.name,
                url: `${config.webAppUrl ?? ''}/auth/accept-invitation?invitationId=${id}`,
              })
          : undefined,
        organizationHooks: {
          beforeCreateOrganization: async ({ organization }) => {
            await assertNameFree(db, organization.slug, 'organization');
          },
          beforeUpdateOrganization: async ({ organization }) => {
            await assertNameFree(db, organization.slug, 'organization');
          },
          // Repository rows would cascade away while their stored history stayed behind; deleting a repository is what purges it (docs/0020).
          beforeDeleteOrganization: async ({ organization }) => {
            const [repository] = await db
              .select({ id: schema.repository.id })
              .from(schema.repository)
              .where(eq(schema.repository.organizationId, organization.id))
              .limit(1);
            if (repository)
              throw APIError.from('CONFLICT', {
                message:
                  'Delete or transfer the organization’s repositories first',
                code: 'ORGANIZATION_HAS_REPOSITORIES',
              });
            // Its apps' owner column would be set null under them, which the app_owner check refuses for a live app; deleting them first keeps their App IDs and slugs from being reused.
            await deleteApps(
              db,
              eq(schema.app.ownerOrganizationId, organization.id),
            );
          },
          afterCreateOrganization: async ({ organization }) => {
            await db
              .insert(schema.organizationSettings)
              .values({ organizationId: organization.id })
              .onConflictDoNothing();
          },
          // `referenceId` has no foreign key, so the organization's OAuth apps and the keys they minted go here.
          afterDeleteOrganization: async ({ organization }) => {
            const apps = await db
              .delete(schema.oauthClient)
              .where(eq(schema.oauthClient.referenceId, organization.id))
              .returning({ clientId: schema.oauthClient.clientId });
            const clientIds = apps.map((app) => app.clientId);
            if (clientIds.length > 0) {
              await db
                .delete(schema.apikey)
                .where(inArray(keyOauthClientId, clientIds));
            }
            await config.onOrganizationDeleted?.(organization.id, clientIds);
          },
        },
        dynamicAccessControl: {
          enabled: true,
        },
        teams: {
          enabled: true,
          allowRemovingAllTeams: true,
        },
      }),
      username({}),
      apiKey({
        defaultPrefix: 'ghost_pat_',
        // In days: OAuth apps with expiring user tokens get keys that last 8 hours.
        keyExpiration: { minExpiresIn: ACCESS_TOKEN_EXPIRES_IN / 86400 },
        // Device-flow keys record the OAuth app that minted them.
        enableMetadata: true,
        // Keys are counted by account, with every other way in, by RateLimitGuard.
        rateLimit: { enabled: false },
      }),
      deviceAuthorization({
        verificationUri: `${config.webAppUrl ?? ''}/device`,
        validateClient: async (clientId) =>
          (await findOauthApp(db, clientId))?.deviceFlowEnabled === true,
      }),
      jwtPlugin,
      oauthPlugin,
      passkey({
        // The browser registers passkeys on the web app's page, so the relying party is its host, not the API's.
        rpID: config.webAppUrl ? new URL(config.webAppUrl).hostname : undefined,
        rpName: 'Ghost',
      }),
      twoFactor({ issuer: 'Ghost' }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
