import { describe, expect, it, vi } from 'vitest';
import { Client } from 'pg';
import {
  buildPostgresPoolConfig,
  getSafePostgresTarget,
  initializeUserStore,
  isMemoryStoreActive,
  isPlaceholderDatabaseUrl,
  redactPostgresCredentials,
  sanitizeDatabaseUrlInput
} from './investorStore.ts';

describe('buildPostgresPoolConfig', () => {
  it('strips ?sslmode=require for Supabase URLs and applies rejectUnauthorized: false in pg.Client', () => {
    const config = buildPostgresPoolConfig(
      'postgresql://postgres.ref:MyP%40ssword@aws-0-eu-central-1.pooler.supabase.com:6543/postgres?sslmode=require&pgbouncer=true',
      true
    );

    expect(config.ssl).toEqual({ rejectUnauthorized: false });
    expect(config.connectionString).toContain('MyP%40ssword');
    expect(config.connectionString).toContain('pgbouncer=true');
    expect(config.connectionString).not.toContain('sslmode=require');

    const client = new Client(config);
    expect(client.ssl).toEqual({ rejectUnauthorized: false });
  });

  it('configures Neon (*.neon.tech) URLs with ssl: { rejectUnauthorized: false } without altering credentials or query params', () => {
    const withQuery = buildPostgresPoolConfig(
      'postgresql://neondb_owner:npg_Sec%2Bret%401@ep-cool-rain-123456-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require',
      true
    );
    expect(withQuery.ssl).toEqual({ rejectUnauthorized: false });
    expect(withQuery.connectionString).toBe(
      'postgresql://neondb_owner:npg_Sec%2Bret%401@ep-cool-rain-123456-pooler.us-east-2.aws.neon.tech/neondb?channel_binding=require'
    );
    expect(new Client(withQuery).ssl).toEqual({ rejectUnauthorized: false });

    const withoutQuery = buildPostgresPoolConfig(
      'postgresql://neondb_owner:pass@ep-cool-rain-123456.us-east-2.aws.neon.tech/neondb',
      false
    );
    expect(withoutQuery.ssl).toEqual({ rejectUnauthorized: false });
    expect(new Client(withoutQuery).ssl).toEqual({ rejectUnauthorized: false });
  });

  it('sanitizes accidental quotes or psql prefix and never leaks passwords in logs/targets', () => {
    const cleaned = sanitizeDatabaseUrlInput(`psql 'postgresql://neondb_owner:MySecret%4099@ep-test.neon.tech/neondb?sslmode=require'`);
    expect(cleaned).toBe('postgresql://neondb_owner:MySecret%4099@ep-test.neon.tech/neondb?sslmode=require');

    const target = getSafePostgresTarget(cleaned);
    expect(target).toEqual({
      host: 'ep-test.neon.tech',
      port: undefined,
      database: 'neondb',
      user: 'neondb_owner',
      sslMode: 'require'
    });
    expect(JSON.stringify(target)).not.toContain('MySecret');

    const redacted = redactPostgresCredentials('connect postgresql://neondb_owner:MySecret%4099@ep-test.neon.tech/neondb failed');
    expect(redacted).not.toContain('MySecret');
    expect(redacted).toContain('neondb_owner:***@ep-test.neon.tech');
  });

  it('keeps local development connections without forced SSL', () => {
    const config = buildPostgresPoolConfig('postgresql://postgres:secret@localhost:5432/electromen', false);
    expect(config.ssl).toBeUndefined();
  });

  it('respects explicit sslmode=disable and sslmode=verify-full', () => {
    const disabled = buildPostgresPoolConfig(
      'postgresql://postgres:secret@db.example.com:5432/app?sslmode=disable',
      true
    );
    expect(disabled.ssl).toBeUndefined();
    expect(disabled.connectionString).toContain('sslmode=disable');

    const verified = buildPostgresPoolConfig(
      'postgresql://postgres:secret@db.example.com:5432/app?sslmode=verify-full',
      true
    );
    expect(verified.ssl).toBeUndefined();
    expect(verified.connectionString).toContain('sslmode=verify-full');
  });

  it('identifies template placeholder DATABASE_URL values and falls back cleanly in preview without PG error logs', async () => {
    expect(isPlaceholderDatabaseUrl('postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require')).toBe(true);
    expect(isPlaceholderDatabaseUrl('postgresql://user:pass@your-neon-host.neon.tech/dbname')).toBe(true);
    expect(isPlaceholderDatabaseUrl('postgresql://neondb_owner:npg_real@ep-cool-rain-123456.us-east-2.aws.neon.tech/neondb?sslmode=require')).toBe(false);
    expect(isPlaceholderDatabaseUrl('postgresql://postgres:secret@localhost:5432/electromen')).toBe(false);

    const prevDbUrl = process.env.DATABASE_URL;
    const prevVercel = process.env.VERCEL;
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      delete process.env.VERCEL;
      process.env.DATABASE_URL = 'postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require';
      await initializeUserStore({
        legacyInvestorFile: 'data/__nonexistent_investors_placeholder__.json',
        legacyClientFile: 'data/__nonexistent_clients_placeholder__.json',
        legacyAdmins: () => []
      });
      expect(isMemoryStoreActive()).toBe(true);
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
      warnSpy.mockRestore();
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
      else delete process.env.DATABASE_URL;
      if (prevVercel !== undefined) process.env.VERCEL = prevVercel;
      else delete process.env.VERCEL;
    }
  });
});
