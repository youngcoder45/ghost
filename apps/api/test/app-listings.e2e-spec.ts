import { randomBytes } from 'node:crypto';

import { type Database, schema } from '@ghost/db';
import type { INestApplication } from '@nestjs/common';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DATABASE } from '../src/database/database.module.js';
import type { Auth } from '../src/lib/auth.js';
import { hasBackends, signUp, startApp } from './harness.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const COMPLETE = {
  longDescription: 'Runs your checks on every push.',
  privacyPolicyUrl: 'https://bot.example/privacy',
  supportUrl: 'https://bot.example/support',
};

describe.skipIf(!hasBackends)('App listings', () => {
  let app: INestApplication;
  let db: Database;
  let owner: { cookie: string; key: string; userId: string };
  let other: { cookie: string; key: string; userId: string };
  const stamp = Date.now();
  let apps = 0;
  const api = () => request(app.getHttpServer());
  const auth = () => app.get<AuthService<Auth>>(AuthService).api;
  const register = (cookie: string, body: object = {}, path = '/api/apps') =>
    api()
      .post(path)
      .set('cookie', cookie)
      .send({
        name: `Listed ${stamp} ${apps++}`,
        homepageUrl: 'https://bot.example',
        permissions: {},
        events: [],
        ...body,
      });
  const get = (slug: string, cookie = owner.cookie) =>
    api().get(`/api/apps/${slug}/listing`).set('cookie', cookie);
  const put = (slug: string, body: object, cookie = owner.cookie) =>
    api().put(`/api/apps/${slug}/listing`).set('cookie', cookie).send(body);
  const list = (slug: string, cookie = owner.cookie) =>
    api().put(`/api/apps/${slug}/listing/listed`).set('cookie', cookie);
  const unlist = (slug: string, cookie = owner.cookie) =>
    api().delete(`/api/apps/${slug}/listing/listed`).set('cookie', cookie);
  const uploadLogo = (slug: string) =>
    api()
      .put(`/api/apps/${slug}/logo`)
      .set('cookie', owner.cookie)
      .set('content-type', 'image/png')
      .send(PNG);
  const rowOf = async (slug: string) =>
    (
      await db
        .select()
        .from(schema.appListing)
        .innerJoin(schema.app, eq(schema.app.id, schema.appListing.appId))
        .where(eq(schema.app.slug, slug))
    )[0].app_listing;
  const listable = async () => {
    const { body } = await register(owner.cookie, {
      description: 'Runs checks',
    }).expect(201);
    await uploadLogo(body.slug).expect(200);
    await put(body.slug, COMPLETE).expect(200);
    return body.slug as string;
  };

  beforeAll(async () => {
    ({ app } = await startApp({
      WEBHOOK_SECRET_KEY: randomBytes(32).toString('base64'),
    }));
    db = app.get<Database>(DATABASE);
    owner = await signUp(app, `lsowner${stamp}`);
    other = await signUp(app, `lsother${stamp}`);
  });

  afterAll(async () => {
    await app?.close();
  });

  it("seeds the draft's short description from the app description, cut to 120 characters", async () => {
    const { body } = await register(owner.cookie, {
      description: 'd'.repeat(150),
    }).expect(201);
    const listing = (await get(body.slug).expect(200)).body;
    expect(listing.shortDescription).toBe('d'.repeat(120));
    expect(listing).toMatchObject({
      categories: [],
      screenshots: [],
      listedAt: null,
    });
    expect(listing.missing).toEqual([
      'logo',
      'longDescription',
      'privacyPolicyUrl',
      'supportUrl',
    ]);
  });

  it('refuses listing with each requirement missing', async () => {
    const { body } = await register(owner.cookie, {
      description: 'Posts statuses',
    }).expect(201);
    const none = await list(body.slug).expect(422);
    expect(none.body).toMatchObject({
      code: 'APP_LISTING_INCOMPLETE',
      missing: ['logo', 'longDescription', 'privacyPolicyUrl', 'supportUrl'],
    });

    await uploadLogo(body.slug).expect(200);
    await put(body.slug, { longDescription: 'Long' }).expect(200);
    const some = await list(body.slug).expect(422);
    expect(some.body.missing).toEqual(['privacyPolicyUrl', 'supportUrl']);

    await put(body.slug, { privacyPolicyUrl: COMPLETE.privacyPolicyUrl });
    const last = await list(body.slug).expect(422);
    expect(last.body.missing).toEqual(['supportUrl']);
    expect((await rowOf(body.slug)).listedAt).toBeNull();
  });

  it('leaves the short description missing when the app has no description to seed it', async () => {
    const { body } = await register(owner.cookie).expect(201);
    expect((await get(body.slug).expect(200)).body.missing).toContain(
      'shortDescription',
    );
  });

  it('lists a complete app and sets first listed once', async () => {
    const slug = await listable();
    const listed = await list(slug).expect(200);
    expect(listed.body.listedAt).toEqual(expect.any(String));
    expect(listed.body.missing).toEqual([]);
    const first = (await rowOf(slug)).firstListedAt;
    expect(first).toBeInstanceOf(Date);

    const unlisted = await unlist(slug).expect(200);
    expect(unlisted.body.listedAt).toBeNull();
    expect((await rowOf(slug)).firstListedAt).toEqual(first);

    await list(slug).expect(200);
    const row = await rowOf(slug);
    expect(row.firstListedAt).toEqual(first);
    expect(row.listedAt).toEqual(expect.any(Date));
  });

  it('refuses clearing a required field or the logo while listed', async () => {
    const slug = await listable();
    await list(slug).expect(200);
    const before = await rowOf(slug);

    const cleared = await put(slug, { privacyPolicyUrl: null }).expect(422);
    expect(cleared.body).toMatchObject({
      code: 'APP_LISTING_INCOMPLETE',
      missing: ['privacyPolicyUrl'],
    });
    const logo = await api()
      .delete(`/api/apps/${slug}/logo`)
      .set('cookie', owner.cookie)
      .expect(422);
    expect(logo.body.code).toBe('APP_LISTED_LOGO_REQUIRED');

    expect(await rowOf(slug)).toEqual(before);
    const [{ logoUrl }] = await db
      .select({ logoUrl: schema.app.logoUrl })
      .from(schema.app)
      .where(eq(schema.app.slug, slug));
    expect(logoUrl).not.toBeNull();

    await unlist(slug).expect(200);
    await put(slug, { privacyPolicyUrl: null }).expect(200);
    await api()
      .delete(`/api/apps/${slug}/logo`)
      .set('cookie', owner.cookie)
      .expect(204);
  });

  it('edits optional fields and categories of a listed app', async () => {
    const slug = await listable();
    await list(slug).expect(200);
    const { body } = await put(slug, {
      termsUrl: 'https://bot.example/terms',
      categories: ['chat', 'testing'],
      longDescription: 'Changed',
    }).expect(200);
    expect(body).toMatchObject({
      termsUrl: 'https://bot.example/terms',
      categories: ['chat', 'testing'],
      longDescription: 'Changed',
      listedAt: expect.any(String),
    });
  });

  it('answers an empty update with the draft unchanged', async () => {
    const { body } = await register(owner.cookie, {
      description: 'Posts statuses',
    }).expect(201);
    const before = (await get(body.slug).expect(200)).body;
    const after = await put(body.slug, {}).expect(200);
    expect(after.body).toEqual(before);
  });

  describe('refuses bad values', () => {
    let slug: string;
    beforeAll(async () => {
      slug = (await register(owner.cookie).expect(201)).body.slug;
    });

    it.each([
      [
        'a 121-character short description',
        { shortDescription: 'x'.repeat(121) },
      ],
      [
        'an over-long long description',
        { longDescription: 'x'.repeat(10_001) },
      ],
      ['an http: privacy policy', { privacyPolicyUrl: 'http://bot.example/p' }],
      ['an http: terms URL', { termsUrl: 'http://bot.example/t' }],
      ['an ftp: support URL', { supportUrl: 'ftp://bot.example/s' }],
      ['a bare word as support', { supportUrl: 'help' }],
      ['3 categories', { categories: ['chat', 'testing', 'security'] }],
      ['an unknown category', { categories: ['gardening'] }],
      ['a repeated category', { categories: ['chat', 'chat'] }],
      ['null categories', { categories: null }],
    ])('%s', async (_name, body) => {
      await put(slug, body).expect(400);
    });

    it('accepts a mailto: support address and the limits themselves', async () => {
      const { body } = await put(slug, {
        supportUrl: 'mailto:help@bot.example',
        shortDescription: 'x'.repeat(120),
        categories: ['chat', 'testing'],
      }).expect(200);
      expect(body.supportUrl).toBe('mailto:help@bot.example');
    });
  });

  it("hides the draft from anyone but the app's managers", async () => {
    const slug = await listable();
    for (const call of [
      get,
      (s: string, c: string) => put(s, {}, c),
      list,
      unlist,
    ])
      await call(slug, other.cookie).expect(404);
    expect((await rowOf(slug)).listedAt).toBeNull();
  });

  it('lets an admin of the owning organization manage the listing', async () => {
    const org = `lsorg${stamp}`;
    const admin = await signUp(app, `lsadmin${stamp}`);
    const member = await signUp(app, `lsmember${stamp}`);
    const organizationId = (await auth().createOrganization({
      body: { name: 'Listing Org', slug: org },
      headers: new Headers({ cookie: owner.cookie }),
    }))!.id;
    await auth().addMember({
      body: { userId: admin.userId, role: 'admin', organizationId },
    });
    await auth().addMember({
      body: { userId: member.userId, role: 'member', organizationId },
    });
    const { body } = await register(
      admin.cookie,
      { description: 'Org bot' },
      `/api/organizations/${org}/apps`,
    ).expect(201);

    expect(
      (await get(body.slug, admin.cookie).expect(200)).body.shortDescription,
    ).toBe('Org bot');
    await put(body.slug, { longDescription: 'Long' }, admin.cookie).expect(200);
    await get(body.slug, member.cookie).expect(403);
    await get(body.slug, other.cookie).expect(404);
  });
});
