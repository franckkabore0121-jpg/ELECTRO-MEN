import { afterEach, describe, expect, it, vi } from 'vitest';

const originalWindow = (globalThis as { window?: unknown }).window;

afterEach(() => {
  vi.resetModules();
  if (originalWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      writable: true,
      configurable: true
    });
  }
});

describe('installAdminFetchInterceptor', () => {
  it('redefines a configurable getter-only window.fetch without throwing and attaches admin headers', async () => {
    const calls: Array<{ url: string; headers: Headers }> = [];
    const baseFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), headers: new Headers(init?.headers) });
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    const mockWindow: Record<string, unknown> = {
      location: { origin: 'https://electromen.test' }
    };
    Object.defineProperty(mockWindow, 'fetch', {
      get: () => baseFetch,
      configurable: true,
      enumerable: true
    });
    Object.defineProperty(globalThis, 'window', {
      value: mockWindow,
      writable: true,
      configurable: true
    });

    const { installAdminFetchInterceptor, setAdminSessionToken } = await import('./adminApi.ts');
    expect(() => installAdminFetchInterceptor()).not.toThrow();

    setAdminSessionToken('admin-tok-123');
    const wrapped = mockWindow.fetch as typeof fetch;
    await wrapped('/api/admin/email-status');

    expect(calls).toHaveLength(1);
    expect(calls[0].headers.get('Authorization')).toBe('Bearer admin-tok-123');
  });

  it('does not throw when window.fetch is a non-configurable getter-only property', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const mockWindow: Record<string, unknown> = {
      location: { origin: 'https://electromen.test' }
    };
    Object.defineProperty(mockWindow, 'fetch', {
      get: () => async () => new Response('{}', { status: 200 }),
      configurable: false,
      enumerable: true
    });
    Object.defineProperty(globalThis, 'window', {
      value: mockWindow,
      writable: true,
      configurable: true
    });

    const { installAdminFetchInterceptor } = await import('./adminApi.ts');
    expect(() => installAdminFetchInterceptor()).not.toThrow();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });
});
