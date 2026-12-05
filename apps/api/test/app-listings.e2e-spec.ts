import { randomBytes, randomUUID } from 'node:crypto';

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
  const shots = (slug: string) => `/api/apps/${slug}/listing/screenshots`;
  const upload = (slug: string, body: Buffer = PNG, cookie = owner.cookie) =>
    api()
      .post(shots(slug))
      .set('cookie', cookie)
      .set('content-type', 'image/png')
      .send(body);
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
      ['a support URL new URL() rejects', { supportUrl: 'https://a:b' }],
      ['an unclosed support host', { supportUrl: 'https://[x' }],
      ['a blank short description', { shortDescription: '   ' }],
      ['a blank long description', { longDescription: ' \n\t' }],
      ['a blank privacy policy', { privacyPolicyUrl: '   ' }],
      ['a blank support contact', { supportUrl: '   ' }],
      ['3 categories', { categories: ['chat', 'testing', 'code-quality'] }],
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

    it('accepts an https support URL', async () => {
      const { body } = await put(slug, {
        supportUrl: 'https://help.example/x',
      }).expect(200);
      expect(body.supportUrl).toBe('https://help.example/x');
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

  describe('screenshots', () => {
    const png = (bytes: number) =>
      Buffer.concat([PNG, Buffer.alloc(bytes - PNG.length)]);
    const slugWithApp = async () =>
      (await register(owner.cookie).expect(201)).body.slug as string;

    it('keeps the logo and earlier screenshots', async () => {
      const slug = await slugWithApp();
      const logo = await uploadLogo(slug).expect(200);
      await upload(slug).expect(201);
      const { body } = await upload(slug).expect(201);

      expect(body.screenshots).toHaveLength(2);
      for (const url of [
        logo.body.url,
        ...body.screenshots.map((s: { url: string }) => s.url),
      ])
        await api().get(new URL(url).pathname).expect(200);
    });

    it('accepts a screenshot up to 5 MB and refuses a larger one', async () => {
      const slug = await slugWithApp();
      await upload(slug, png(3 * 1024 * 1024)).expect(201);
      await upload(slug, png(5 * 1024 * 1024)).expect(201);
      await upload(slug, png(5 * 1024 * 1024 + 1)).expect(413);
    });

    it('refuses an unsupported type and answers managers only', async () => {
      const slug = await slugWithApp();
      await api()
        .post(shots(slug))
        .set('cookie', owner.cookie)
        .set('content-type', 'image/gif')
        .send(PNG)
        .expect(415);
      await upload(slug, PNG, other.cookie).expect(404);
      expect((await get(slug).expect(200)).body.screenshots).toEqual([]);
    });

    it('caps screenshots at 5', async () => {
      const slug = await slugWithApp();
      for (let i = 0; i < 5; i++) await upload(slug).expect(201);
      const refused = await upload(slug).expect(422);
      expect(refused.body.code).toBe('TOO_MANY_SCREENSHOTS');
      expect((await get(slug)).body.screenshots).toHaveLength(5);
    });

    it('reorders and deletes', async () => {
      const slug = await slugWithApp();
      await upload(slug).expect(201);
      await upload(slug).expect(201);
      const { body } = await upload(slug).expect(201);
      const ids = body.screenshots.map((s: { id: string }) => s.id);
      const reversed = [...ids].reverse();

      const reordered = await api()
        .put(`${shots(slug)}/order`)
        .set('cookie', owner.cookie)
        .send({ ids: reversed })
        .expect(200);
      expect(
        reordered.body.screenshots.map((s: { id: string }) => s.id),
      ).toEqual(reversed);

      const swapped = await api()
        .put(`${shots(slug)}/order`)
        .set('cookie', owner.cookie)
        .send({ ids: [reversed[1], reversed[0], reversed[2]] })
        .expect(200);
      expect(swapped.body.screenshots.map((s: { id: string }) => s.id)).toEqual(
        [reversed[1], reversed[0], reversed[2]],
      );

      const gone = swapped.body.screenshots[0];
      await api()
        .delete(`${shots(slug)}/${gone.id}`)
        .set('cookie', owner.cookie)
        .expect(204);
      await api().get(new URL(gone.url).pathname).expect(404);
      const rows = await db
        .select({ position: schema.appListingScreenshot.position })
        .from(schema.appListingScreenshot)
        .innerJoin(
          schema.app,
          eq(schema.app.id, schema.appListingScreenshot.appId),
        )
        .where(eq(schema.app.slug, slug))
        .orderBy(schema.appListingScreenshot.position);
      expect(rows.map((r) => r.position)).toEqual([0, 1]);

      const next = await upload(slug).expect(201);
      expect(next.body.screenshots).toHaveLength(3);
    });

    it('swaps two screenshots', async () => {
      const slug = await slugWithApp();
      await upload(slug).expect(201);
      const { body } = await upload(slug).expect(201);
      const ids = body.screenshots.map((s: { id: string }) => s.id);
      const { body: swapped } = await api()
        .put(`${shots(slug)}/order`)
        .set('cookie', owner.cookie)
        .send({ ids: [...ids].reverse() })
        .expect(200);
      expect(swapped.screenshots.map((s: { id: string }) => s.id)).toEqual(
        [...ids].reverse(),
      );
    });

    it('refuses an order that is not exactly the current ids', async () => {
      const slug = await slugWithApp();
      const { body } = await upload(slug).expect(201);
      await upload(slug).expect(201);
      const [first] = body.screenshots;
      const order = (ids: unknown) =>
        api()
          .put(`${shots(slug)}/order`)
          .set('cookie', owner.cookie)
          .send({ ids });
      await order([first.id]).expect(400);
      await order([first.id, first.id]).expect(400);
      await order([first.id, 'als_nope']).expect(400);
    });

    it('answers 404 for a screenshot of another app', async () => {
      const slug = await slugWithApp();
      const elsewhere = await slugWithApp();
      const { body } = await upload(elsewhere).expect(201);
      await api()
        .delete(`${shots(slug)}/${body.screenshots[0].id}`)
        .set('cookie', owner.cookie)
        .expect(404);
      expect((await get(elsewhere)).body.screenshots).toHaveLength(1);
    });
  });
  describe('marketplace', () => {
    const market = (query: object = {}) =>
      api().get('/api/marketplace/apps').query(query);
    const listed = async (name: string, shortDescription?: string) => {
      const { body } = await register(owner.cookie, {
        name,
        description: 'Runs checks',
      }).expect(201);
      await uploadLogo(body.slug).expect(200);
      await put(body.slug, {
        ...COMPLETE,
        ...(shortDescription && { shortDescription }),
      }).expect(200);
      await list(body.slug).expect(200);
      return body.slug as string;
    };
    const slugs = (body: { apps: { slug: string }[] }) =>
      body.apps.map((a) => a.slug);

    it('lists only listed apps, newest first listed first, to anyone', async () => {
      const tag = `Mk${stamp}a`;
      const older = await listed(`${tag} one`);
      const newer = await listed(`${tag} two`);
      await register(owner.cookie, { name: `${tag} draft` }).expect(201);

      const { body } = await market({ q: tag }).expect(200);
      expect(slugs(body)).toEqual([newer, older]);
      expect(body.nextCursor).toBeNull();
      expect(body.apps[0]).toEqual({
        slug: newer,
        name: `${tag} two`,
        logoUrl: expect.any(String),
        shortDescription: 'Runs checks',
        categories: [],
        owner: { login: `lsowner${stamp}`, type: 'user' },
      });

      await unlist(older).expect(200);
      await list(older).expect(200);
      expect(slugs((await market({ q: tag })).body)).toEqual([newer, older]);
    });

    it('never lists a deleted app', async () => {
      const tag = `Mk${stamp}b`;
      const slug = await listed(`${tag} gone`);
      expect(slugs((await market({ q: tag })).body)).toEqual([slug]);
      await api()
        .delete(`/api/apps/${slug}`)
        .set('cookie', owner.cookie)
        .expect(204);
      expect((await market({ q: tag }).expect(200)).body.apps).toEqual([]);
      await api().get(`/api/apps/${slug}`).expect(404);
    });

    it('searches name and short description, case ignored', async () => {
      const tag = `Mk${stamp}c`;
      const slug = await listed(`${tag} plain`, `Zebra${stamp} deploys`);
      expect(slugs((await market({ q: `zebra${stamp}` })).body)).toEqual([
        slug,
      ]);
      expect(slugs((await market({ q: `ZEBRA${stamp}` })).body)).toEqual([
        slug,
      ]);
      expect(slugs((await market({ q: tag.toUpperCase() })).body)).toEqual([
        slug,
      ]);
    });

    it('matches % and _ literally', async () => {
      const tag = `Mk${stamp}d`;
      await listed(`${tag} plain`);
      const percent = await listed(`${tag} 50% off`);
      const underscore = await listed(`${tag} a_b`);
      const { apps } = (await market({ q: '%' }).expect(200)).body;
      expect(apps.length).toBeGreaterThan(0);
      for (const found of apps)
        expect(`${found.name} ${found.shortDescription}`).toContain('%');
      expect(slugs((await market({ q: `${tag} 50%` })).body)).toEqual([
        percent,
      ]);
      expect((await market({ q: `${tag}%` })).body.apps).toEqual([]);
      expect(slugs((await market({ q: `${tag} a_b` })).body)).toEqual([
        underscore,
      ]);
      expect((await market({ q: `${tag} a\\b` })).body.apps).toEqual([]);
    });

    it('filters by category and refuses an unknown one', async () => {
      const tag = `Mk${stamp}e`;
      const tagged = await listed(`${tag} tagged`);
      await listed(`${tag} plain`);
      await put(tagged, { categories: ['code-quality'] }).expect(200);
      const { body } = await market({
        q: tag,
        category: 'code-quality',
      }).expect(200);
      expect(slugs(body)).toEqual([tagged]);
      await market({ category: 'nope' }).expect(400);
      await market({ q: 'x'.repeat(101) }).expect(400);
    });

    it('pages with a cursor', async () => {
      const tag = `Mk${stamp}f`;
      const { body } = await register(owner.cookie, {
        name: `${tag} seed`,
      }).expect(201);
      const [seed] = await db
        .select()
        .from(schema.app)
        .where(eq(schema.app.slug, body.slug));
      const { id: _id, numericId: _numericId, ...template } = seed!;
      for (let i = 0; i < 25; i++) {
        const botUserId = randomUUID();
        await db.insert(schema.user).values({
          id: botUserId,
          kind: 'bot',
          name: `${tag} ${i}`,
          username: `${tag.toLowerCase()}-${i}[bot]`,
          email: `${tag.toLowerCase()}-${i}@bots.invalid`,
        });
        const [row] = await db
          .insert(schema.app)
          .values({
            ...template,
            slug: `${tag.toLowerCase()}-${i}`,
            name: `${tag} ${i}`,
            logoUrl: 'https://logo.example/x.png',
            botUserId,
            oauthClientId: null,
          })
          .returning({ id: schema.app.id });
        await db.insert(schema.appListing).values({
          appId: row!.id,
          shortDescription: 's',
          longDescription: 'l',
          privacyPolicyUrl: 'https://bot.example/p',
          supportUrl: 'https://bot.example/s',
          listedAt: new Date(),
          firstListedAt: new Date(Date.now() + i),
        });
      }
      const one = (await market({ q: tag }).expect(200)).body;
      expect(one.apps).toHaveLength(24);
      expect(one.nextCursor).toEqual(expect.any(String));
      const two = (await market({ q: tag, cursor: one.nextCursor }).expect(200))
        .body;
      expect(two.apps).toHaveLength(1);
      expect(two.nextCursor).toBeNull();
      await market({ cursor: 'garbage' }).expect(400);
    });

    it('shows the listing on the public page only while listed', async () => {
      const slug = await listable();
      expect(
        (await api().get(`/api/apps/${slug}`).expect(200)).body.listing,
      ).toBeNull();
      await list(slug).expect(200);
      await put(slug, {
        categories: ['code-quality'],
        termsUrl: 'https://bot.example/terms',
      }).expect(200);
      const { body } = await api().get(`/api/apps/${slug}`).expect(200);
      expect(body.listing).toEqual({
        shortDescription: 'Runs checks',
        longDescription: COMPLETE.longDescription,
        privacyPolicyUrl: COMPLETE.privacyPolicyUrl,
        supportUrl: COMPLETE.supportUrl,
        termsUrl: 'https://bot.example/terms',
        categories: ['code-quality'],
        screenshots: [],
      });
      await unlist(slug).expect(200);
      expect((await api().get(`/api/apps/${slug}`)).body.listing).toBeNull();
    });
  });
});
