import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import nodemailer from 'nodemailer';

function load(file: string, imports: Record<string, any>, env = process.env) {
  const exports: any = {};
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
  } }).outputText;
  new Function('require', 'exports', 'process', code)((name: string) => {
    if (name === 'server-only') return {};
    assert.ok(name in imports, `Unexpected import ${name}`);
    return imports[name];
  }, exports, { env });
  return exports;
}
const response = { NextResponse: { json: (data: any, options: any = {}) => ({
  data, status: options.status || 200, headers: options.headers,
  cookies: { set() {}, delete() {} },
}) } };

export async function run() {
  const buckets = new Map<string, number>();
  let checks = 0, unavailable = false, valid = false;
  const login = load('app/api/staff/local-login/route.ts', {
    'next/server': response, 'node:crypto': crypto,
    '@/lib/staffSession': { STAFF_ACCESS_COOKIE: 'access', STAFF_LOCAL_SESSION_COOKIE: 'local' },
    '@/lib/localStaffAuth': { createLocalStaffSession: async () => {
      checks++;
      if (!valid) throw new Error('Database details must never reach clients');
      return { session: {}, sessionToken: 'sample' };
    } },
    '@/lib/ratelimit': { sharedRateLimit: async (id: string, key: string, limit: number, window: number, strict: boolean) => {
      assert.equal(strict, true);
      if (unavailable) throw new Error('Offline');
      const bucket = `${key}:${id}`;
      const count = (buckets.get(bucket) || 0) + 1;
      buckets.set(bucket, count);
      return { allowed: count <= limit, resetAt: Date.now() + window };
    } },
  });
  const signIn = (username: string, ip = '192.0.2.1', password = 'incorrect') => login.POST(new Request('https://staff.example/api/staff/local-login', {
    method: 'POST', headers: { 'x-forwarded-for': ip }, body: JSON.stringify({ username, password }),
  }));
  for (let i = 0; i < 15; i++) {
    const result = await signIn(' Test_User ', `192.0.2.${i}`);
    assert.equal(result.status, 400);
    assert.equal(result.data.error, 'Invalid username or password.');
  }
  assert.equal((await signIn('test_user', '198.51.100.1')).status, 429);
  assert.equal(checks, 15, 'Changing IP or username casing must not bypass the account limit');
  valid = true;
  assert.equal((await signIn('other_worker')).status, 200, 'Shared Wi-Fi must allow other staff');
  unavailable = true;
  assert.equal((await signIn('another')).status, 503);
  assert.equal(checks, 16, 'Limiter outage must not bypass throttling');
  assert.equal((await signIn('another', '192.0.2.1', 'x'.repeat(1025))).status, 400);

  const strictLimiter = load('lib/ratelimit.ts', {
    '@/lib/supabaseClient': { getSupabaseServer: () => ({ rpc: async () => ({ error: 'offline' }) }) },
  });
  await assert.rejects(strictLimiter.sharedRateLimit('ip', 'login', 15, 1000, true));
  assert.equal((await strictLimiter.sharedRateLimit('ip', 'public')).allowed, true);

  // Exercise all public data-entry/lookup/payment handlers with an unresolved shop.
  // None may reach customer records or Square, regardless of a submitted token.
  const publicImports: Record<string, any> = {
    'next/server': response, crypto: { default: crypto },
    '@/lib/processorContext': { getProcessorContextForHostname: async () => ({ id: null, slug: '' }) },
    '@/lib/ratelimit': { sharedRateLimit: async () => ({ allowed: true }) },
    '@/lib/supabaseClient': { getSupabaseServer: () => ({ from: () => { throw new Error('UNSCOPED DATABASE ACCESS'); } }) },
    '@/lib/siteSettings': { getPublicSiteSettings: async () => ({ publicCopy: {} }) },
    '@/lib/identifiers': { identifierSettingsFromPublicCopy: () => ({}), normalizeConfirmationInput: (v: string) => v, confirmationSearchCandidates: () => [] },
    '@/lib/square': { getSquareConfig: () => ({}), createSquareProcessingPaymentLink: () => { throw new Error('UNEXPECTED PAYMENT'); } },
    '@/lib/publicIntakeSafety': { PUBLIC_DROP_RATE_LIMIT: { limit: 100, windowMs: 60_000 } },
  };
  for (const path of ['public-status', 'public-drop', 'square/create-processing-payment-link']) {
    const file = `app/api/${path}/route.ts`;
    const imports = { ...publicImports };
    for (const match of fs.readFileSync(file, 'utf8').matchAll(/from ['"]([^'"]+)['"]/g)) {
      imports[match[1]] ??= {};
    }
    const route = load(file, imports);
    const result = await route.POST(new Request(`https://unknown.example/api/${path}`, {
      method: 'POST', headers: { host: 'unknown.example' }, body: JSON.stringify({ token: 'private-token', publicToken: 'private-token' }),
    }));
    const data = result instanceof Response ? await result.json() : result.data;
    assert.equal(data.ok, false);
    assert.match(data.error, /shop is temporarily unavailable/);
  }

  const config = load('next.config.ts', {}).default;
  const headers = (await config.headers())[0].headers;
  assert.equal(headers.find((h: any) => h.key === 'X-Frame-Options').value, 'SAMEORIGIN');
  assert.match(headers.find((h: any) => h.key === 'Content-Security-Policy').value, /object-src 'self' blob:/);
  // Generate a MIME email with the upgraded library without contacting SMTP.
  const email = await nodemailer.createTransport({ streamTransport: true, buffer: true }).sendMail({
    from: 'shop@example.invalid', to: 'customer@example.invalid', subject: 'Ready for pickup',
    text: 'Your order is ready.', html: '<p>Your order is ready.</p>',
    attachments: [{ filename: 'intake.pdf', content: Buffer.from('%PDF-1.4 test') }],
  });
  assert.ok(email.messageId);
  assert.match(email.message.toString(), /filename=intake.pdf/);

  // Production host resolution must not substitute the configured default shop.
  let lookupError = false;
  const context = load('lib/processorContext.ts', {
    '@supabase/supabase-js': { createClient: () => ({ from: () => ({ select() { return this; },
      eq(field: string, value: string) { this.found = field === 'slug' || value === 'shop.example'; return this; },
      async maybeSingle() { return { data: this.found ? { id: 'shop', slug: 'shop' } : null, error: lookupError ? 'offline' : null }; },
      found: false,
    }) }) },
    'next/headers': {}, '@/lib/staffSession': { STAFF_ACCESS_COOKIE: 'access' },
  }, { NODE_ENV: 'production', DEFAULT_PROCESSOR_SLUG: 'shop', SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test' });
  assert.equal((await context.getProcessorContextForHostname('shop.example')).id, 'shop');
  assert.equal((await context.getProcessorContextForHostname('unknown.example')).id, null);
  assert.equal((await context.getProcessorContextForHostname('')).id, null);
  lookupError = true;
  assert.equal((await context.getProcessorContextForHostname('outage.example')).id, null);

  // Replay migrations in an isolated database, including Supabase-like browser grants.
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create table processors(id uuid primary key); create table jobs(id uuid primary key,tag text,confirmation text);
      create table staff_local_users(id uuid); create table staff_local_sessions(id uuid);`);
    for (const file of ['2026-03-26-hardening.sql', '2026-04-07-generic-rpc-aliases.sql', '2026-08-24-square-payment-links.sql']) {
      await db.exec(fs.readFileSync(`sql/${file}`, 'utf8').replace('create extension if not exists pgcrypto;', ''));
    }
    await db.exec('grant all on all tables in schema public to anon, authenticated;');
    const migration = fs.readFileSync('sql/2026-12-07-security-permissions.sql', 'utf8');
    await db.exec(migration);
    await db.exec(migration); // Safe to reapply.
    const functions = await db.query<any>(`select has_function_privilege('anon',p.oid,'EXECUTE') as anon,
      has_function_privilege('authenticated',p.oid,'EXECUTE') as browser,
      has_function_privilege('service_role',p.oid,'EXECUTE') as server
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
      and p.proname in ('mcafee_rate_limit','shared_rate_limit','mcafee_log_call','log_processor_call','mcafee_mark_called','mark_processor_called')`);
    assert.equal(functions.rows.length, 6);
    assert.ok(functions.rows.every(r => !r.anon && !r.browser && r.server));
    for (const table of ['square_payment_links', 'api_rate_limits', 'staff_local_users', 'staff_local_sessions']) {
      const result = await db.query<any>(`select relrowsecurity, has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE') as anon,
        has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE') as browser from pg_class where oid=$1::regclass`, [`public.${table}`]);
      assert.ok(result.rows[0].relrowsecurity && !result.rows[0].anon && !result.rows[0].browser);
    }
    await db.exec('set role service_role');
    const allowed = await db.query<any>("select public.shared_rate_limit('test',1,60) as result");
    assert.equal(allowed.rows[0].result.allowed, true);
    assert.equal((await db.query<any>("select public.shared_rate_limit('test',1,60) as result")).rows[0].result.allowed, false);
    await db.exec('reset role; set role anon');
    await assert.rejects(db.query("select public.mark_processor_called('sample')"), /permission denied/);
    await assert.rejects(db.query('select * from square_payment_links'), /permission denied/);
  } finally { await db.close(); }
}
