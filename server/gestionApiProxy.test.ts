import { describe, expect, it, vi } from 'vitest';
import {
  SiteGestionProxyError,
  createSiteGestionManager,
  fetchSiteGestionDecisions,
  getSiteGestionStatus,
  listSiteGestionManagers,
  resolveOfficialSiteBaseUrl,
  updateSiteGestionManagerPermissions
} from './gestionApiProxy.ts';

describe('gestionApiProxy', () => {
  it('reports missing SITE_GESTION_API_TOKEN clearly without exposing secrets', () => {
    const status = getSiteGestionStatus({
      OFFICIAL_SITE_URL: 'https://electromen-site-officiel.vercel.app'
    });
    expect(status.configured).toBe(false);
    expect(status.missingEnv).toContain('SITE_GESTION_API_TOKEN');
    expect(status.gestionUrl).toBe('https://electromen-site-officiel.vercel.app/gestion');
    expect(status.message).toMatch(/SITE_GESTION_API_TOKEN/);
  });

  it('blocks SSRF targets such as cloud metadata and private IP addresses', () => {
    expect(() =>
      resolveOfficialSiteBaseUrl({ OFFICIAL_SITE_URL: 'http://169.254.169.254/latest' })
    ).toThrow(SiteGestionProxyError);
    expect(() =>
      resolveOfficialSiteBaseUrl({ OFFICIAL_SITE_URL: 'https://10.0.0.1' })
    ).toThrow(SiteGestionProxyError);
    expect(() =>
      resolveOfficialSiteBaseUrl({ OFFICIAL_SITE_URL: 'https://192.168.1.5' })
    ).toThrow(SiteGestionProxyError);
  });

  it('creates a gestion manager, toggles permissions immediately, and syncs decisions via the website API', async () => {
    const env = {
      OFFICIAL_SITE_URL: 'https://electromen-site-officiel.vercel.app',
      SITE_GESTION_API_TOKEN: 'secret-token-for-test-only'
    };

    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            manager: {
              id: 'mgr-1',
              email: 'gestion1@electromen.bf',
              name: 'Gestionnaire Un',
              role: 'gestion',
              permissions: ['view_investments', 'view_orders']
            }
          }),
          { status: 201 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            manager: {
              id: 'mgr-1',
              email: 'gestion1@electromen.bf',
              role: 'gestion',
              permissions: ['view_investments', 'confirm_investments', 'view_orders']
            }
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            managers: [
              {
                id: 'mgr-1',
                email: 'gestion1@electromen.bf',
                role: 'gestion',
                permissions: ['view_investments', 'confirm_investments', 'view_orders']
              }
            ]
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            decisions: [
              {
                id: 'fund-99',
                entityType: 'fund_request',
                reference: 'DEP-99',
                status: 'Confirmé',
                source: 'gestion_web',
                decidedBy: 'gestion1@electromen.bf',
                decidedAt: '2026-12-28T11:00:00.000Z'
              }
            ]
          }),
          { status: 200 }
        )
      );

    const created = await createSiteGestionManager(
      {
        email: 'Gestion1@Electromen.BF',
        password: 'Kabo#Secure92!',
        name: 'Gestionnaire Un',
        permissions: ['view_investments', 'view_orders', 'unauthorized_perm']
      },
      { env, fetchImpl: fetchMock }
    );
    expect(created.role).toBe('gestion');
    expect(created.permissions).toEqual(['view_investments', 'view_orders']);

    const sentBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(sentBody.role).toBe('gestion');
    expect(sentBody.permissions).toEqual(['view_investments', 'view_orders']);

    const updated = await updateSiteGestionManagerPermissions(
      'mgr-1',
      ['view_investments', 'confirm_investments', 'view_orders'],
      { env, fetchImpl: fetchMock }
    );
    expect(updated.permissions).toContain('confirm_investments');

    const listed = await listSiteGestionManagers({ env, fetchImpl: fetchMock });
    expect(listed).toHaveLength(1);

    const synced = await fetchSiteGestionDecisions({ env, fetchImpl: fetchMock });
    expect(synced.decisions).toHaveLength(1);
    expect(synced.decisions[0].source).toBe('gestion_web');
    expect(synced.gestionUrl).toBe('https://electromen-site-officiel.vercel.app/gestion');
  });

  it('redacts the API token and returns explicit French errors when upstream fails', async () => {
    const env = {
      OFFICIAL_SITE_URL: 'https://electromen-site-officiel.vercel.app',
      SITE_GESTION_API_TOKEN: 'super-secret-token-xyz'
    };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: 'Invalid token super-secret-token-xyz' }),
        { status: 401 }
      )
    );

    await expect(listSiteGestionManagers({ env, fetchImpl: fetchMock })).rejects.toThrow(/\[REDACTED\]/);
  });

  it('normalizes courseEnrollments, payments, and dividends and strips catalog permissions', async () => {
    const env = {
      OFFICIAL_SITE_URL: 'https://electromen-site-officiel.vercel.app',
      SITE_GESTION_API_TOKEN: 'secret-token-for-test-only'
    };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          courseEnrollments: [
            {
              id: 'enr-42',
              reference: 'FORM-42',
              status: 'Confirmé',
              decidedBy: 'gestion@electromen.bf',
              decidedAt: '2026-12-28T12:00:00.000Z'
            }
          ],
          payments: [
            {
              id: 'pay-7',
              reference: 'PAY-7',
              status: 'approved',
              decidedBy: 'gestion@electromen.bf',
              decidedAt: '2026-12-28T12:05:00.000Z'
            }
          ],
          dividends: [
            {
              id: 'div-3',
              reference: 'DIV-3',
              status: 'distributed',
              decidedBy: 'gestion@electromen.bf',
              decidedAt: '2026-12-28T12:10:00.000Z'
            }
          ]
        }),
        { status: 200 }
      )
    );

    const synced = await fetchSiteGestionDecisions({ env, fetchImpl: fetchMock });
    expect(synced.decisions).toHaveLength(3);
    expect(synced.decisions.map((d) => d.entityType)).toEqual([
      'fund_request',
      'course_enrollment',
      'dividend'
    ]);
  });

  it('surfaces explicit diagnostics on Vercel FUNCTION_INVOCATION_FAILED and NOT_FOUND plain-text responses', async () => {
    const env = {
      OFFICIAL_SITE_URL: 'https://electromen-site-officiel.vercel.app',
      SITE_GESTION_API_TOKEN: 'secret-token-for-test-only'
    };

    const fetchCrash = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response('A server error has occurred\nFUNCTION_INVOCATION_FAILED', {
        status: 500,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'x-vercel-error': 'FUNCTION_INVOCATION_FAILED',
          'x-vercel-id': 'fra1::abc-123'
        }
      })
    );

    await expect(listSiteGestionManagers({ env, fetchImpl: fetchCrash })).rejects.toMatchObject({
      status: 502,
      code: 'SITE_API_FUNCTION_CRASHED',
      upstreamStatus: 500,
      vercelError: 'FUNCTION_INVOCATION_FAILED',
      vercelId: 'fra1::abc-123',
      endpoint: '/api/gestion/managers'
    });

    const fetchNotFound = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response('The page could not be found\nNOT_FOUND', {
        status: 404,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'x-vercel-error': 'NOT_FOUND',
          'x-vercel-id': 'fra1::xyz-789'
        }
      })
    );

    await expect(fetchSiteGestionDecisions({ env, fetchImpl: fetchNotFound })).rejects.toMatchObject({
      status: 404,
      code: 'SITE_API_NOT_FOUND',
      upstreamStatus: 404,
      vercelError: 'NOT_FOUND',
      endpoint: '/api/gestion/decisions'
    });
  });

  it('supports raw JSON array payloads from upstream managers and decisions endpoints', async () => {
    const env = {
      OFFICIAL_SITE_URL: 'https://electromen-site-officiel.vercel.app',
      SITE_GESTION_API_TOKEN: 'secret-token-for-test-only'
    };

    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            { id: 'mgr-arr', email: 'arr@electromen.bf', role: 'gestion', permissions: ['view_orders'] }
          ]),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              id: 'dec-arr',
              entityType: 'order',
              status: 'traitee',
              decidedBy: 'arr@electromen.bf',
              decidedAt: '2026-12-29T09:00:00.000Z'
            }
          ]),
          { status: 200 }
        )
      );

    const managers = await listSiteGestionManagers({ env, fetchImpl: fetchMock });
    expect(managers).toHaveLength(1);
    expect(managers[0].id).toBe('mgr-arr');

    const decisions = await fetchSiteGestionDecisions({ env, fetchImpl: fetchMock });
    expect(decisions.decisions).toHaveLength(1);
    expect(decisions.decisions[0].entityType).toBe('order');
  });

  it('handles role and empty/postgres extra_roles safely and forwards Authorization Bearer on GET and POST', async () => {
    const env = {
      OFFICIAL_SITE_URL: 'https://electromen-site-officiel.vercel.app',
      SITE_GESTION_API_TOKEN: 'srv-token-abc'
    };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            manager: {
              id: 'mgr-extra-1',
              email: 'extra@electromen.bf',
              role: 'gestion',
              extra_roles: [],
              permissions: ['view_investments']
            }
          }),
          { status: 201 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            managers: [
              { id: 'mgr-null', email: 'null@electromen.bf', role: 'gestion', extra_roles: null, permissions: [] },
              { id: 'mgr-pg', email: 'pg@electromen.bf', role: 'gestion', extra_roles: '{audit,finance}', permissions: [] },
              { id: 'mgr-empty-pg', email: 'empty@electromen.bf', role: 'gestion', extra_roles: '{}', permissions: [] }
            ]
          }),
          { status: 200 }
        )
      );

    const created = await createSiteGestionManager(
      {
        email: 'extra@electromen.bf',
        password: 'Kabo#Secure92!',
        extra_roles: [],
        permissions: ['view_investments']
      },
      { env, fetchImpl: fetchMock, actor: 'principal@electromen.bf' }
    );
    expect(created.role).toBe('gestion');
    expect(created.extra_roles).toEqual([]);

    const postHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(postHeaders.Authorization).toBe('Bearer srv-token-abc');
    expect(postHeaders['X-Admin-Actor']).toBe('principal@electromen.bf');
    const postBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(postBody.extra_roles).toEqual([]);

    const listed = await listSiteGestionManagers({ env, fetchImpl: fetchMock, actor: 'principal@electromen.bf' });
    const getHeaders = fetchMock.mock.calls[1]?.[1]?.headers as Record<string, string>;
    expect(getHeaders.Authorization).toBe('Bearer srv-token-abc');
    expect(listed.map((m) => m.extra_roles)).toEqual([[], ['audit', 'finance'], []]);
  });

  it('returns clear SQL error details instead of a generic 502 error', async () => {
    const env = {
      OFFICIAL_SITE_URL: 'https://electromen-site-officiel.vercel.app',
      SITE_GESTION_API_TOKEN: 'srv-token-sql'
    };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: 'column "extra_roles" of relation "gestion_managers" does not exist',
          code: '42703',
          details: 'Missing column extra_roles on INSERT',
          hint: 'Run ALTER TABLE gestion_managers ADD COLUMN extra_roles text[] DEFAULT \'{}\';'
        }),
        { status: 500, headers: { 'content-type': 'application/json' } }
      )
    );

    await expect(listSiteGestionManagers({ env, fetchImpl: fetchMock })).rejects.toMatchObject({
      status: 500,
      code: 'SITE_API_SQL_ERROR',
      sqlCode: '42703',
      sqlDetails: 'Missing column extra_roles on INSERT',
      message: expect.stringContaining('42703')
    });

    const fetchInvalid = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            code: '22P02',
            message: 'invalid input syntax for type uuid: "mgr-bad"'
          }
        }),
        { status: 500, headers: { 'content-type': 'application/json' } }
      )
    );

    await expect(listSiteGestionManagers({ env, fetchImpl: fetchInvalid })).rejects.toMatchObject({
      status: 400,
      code: 'SITE_API_SQL_ERROR',
      sqlCode: '22P02',
      message: expect.stringContaining('invalid input syntax for type uuid')
    });
  });
});
