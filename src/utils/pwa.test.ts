import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import app, { ensureServerInitialized } from '../../server.ts';

describe('PWA manifest, service worker, headers, and install UX rules', () => {
  it('validates public/manifest.webmanifest fields and icon files exist cleanly', () => {
    const manifestPath = path.resolve(process.cwd(), 'public', 'manifest.webmanifest');
    const raw = fs.readFileSync(manifestPath, 'utf8');
    const manifest = JSON.parse(raw) as {
      id: string;
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      theme_color: string;
      background_color: string;
      icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
    };

    expect(manifest.id).toBe('/');
    expect(manifest.name).toBe('ELECTRO-MEN');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
    expect(manifest.theme_color).toBe('#d4af37');
    expect(manifest.background_color).toBe('#ffffff');

    const has192Any = manifest.icons.some((i) => i.sizes === '192x192' && i.purpose === 'any');
    const has512Any = manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any');
    const has512Maskable = manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable');
    expect(has192Any).toBe(true);
    expect(has512Any).toBe(true);
    expect(has512Maskable).toBe(true);

    for (const icon of manifest.icons) {
      const iconFile = path.resolve(process.cwd(), 'public', icon.src.replace(/^\//, ''));
      expect(fs.existsSync(iconFile)).toBe(true);
    }
  });

  it('validates index.html manifest link, early beforeinstallprompt capture, and sw.js handlers', () => {
    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(indexHtml).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(indexHtml).toContain('<meta name="theme-color" content="#d4af37" />');
    expect(indexHtml).toContain("window.addEventListener('beforeinstallprompt'");
    expect(indexHtml).toContain('e.preventDefault()');

    const swJs = fs.readFileSync(path.resolve(process.cwd(), 'public', 'sw.js'), 'utf8');
    expect(swJs).toContain("self.addEventListener('install'");
    expect(swJs).toContain("self.addEventListener('activate'");
    expect(swJs).toContain("self.addEventListener('fetch'");

    const vercelConfig = fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8');
    expect(vercelConfig).toContain('"source": "/manifest.webmanifest"');
    expect(vercelConfig).toContain('"source": "/sw.js"');
    expect(vercelConfig).toContain("worker-src 'self'");
    expect(vercelConfig).toContain("manifest-src 'self'");
  });

  it('serves /manifest.webmanifest and /sw.js with compliant headers and CSP from Express', async () => {
    await ensureServerInitialized();
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        throw new Error('Server address unavailable');
      }
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      const manifestRes = await fetch(`${baseUrl}/manifest.webmanifest`);
      expect(manifestRes.status).toBe(200);
      expect(manifestRes.headers.get('content-type')).toContain('application/manifest+json');
      expect(manifestRes.headers.get('content-security-policy')).toContain("manifest-src 'self'");
      const manifestJson = await manifestRes.json() as { name: string };
      expect(manifestJson.name).toBe('ELECTRO-MEN');

      const swRes = await fetch(`${baseUrl}/sw.js`);
      expect(swRes.status).toBe(200);
      expect(swRes.headers.get('content-type')).toContain('application/javascript');
      expect(swRes.headers.get('service-worker-allowed')).toBe('/');
      expect(swRes.headers.get('cache-control')).toContain('no-store');
      expect(swRes.headers.get('content-security-policy')).toContain("worker-src 'self'");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    }
  });

  it('enforces zero-blue ELECTRO-MEN palette, official logo, and no Chrome/Edge manual help modal', () => {
    const pwaButtonSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'PWAInstallButton.tsx'),
      'utf8'
    );
    const headerSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'Header.tsx'),
      'utf8'
    );

    // Zero blue colors or blue badges in PWA button / modal & Header
    const bluePattern = /#0ea5e9|#0284c7|#0369a1|bg-sky-|bg-blue-|text-cyan-|text-indigo-|text-blue-|border-blue-/i;
    expect(pwaButtonSource).not.toMatch(bluePattern);
    expect(headerSource).not.toMatch(bluePattern);

    // Must use official logo & direct native prompt / iOS-only guide
    expect(pwaButtonSource).toContain('/assets/aistudio/Image_1_397aca35.jpeg');
    expect(pwaButtonSource).toContain('if (!isOpen || !isIOS) return null;');
    expect(pwaButtonSource).toContain('if (isInstalled || (!canNativeInstall && !isIOS))');
    expect(pwaButtonSource).not.toContain('Chrome / Edge');
    expect(pwaButtonSource).not.toContain("barre d’adresse");
    expect(pwaButtonSource).toContain('Partager');
    expect(pwaButtonSource).toContain('Sur l’écran d’accueil');

    // Header must stay free of in-app Install / Download UI controls
    expect(headerSource).not.toContain('PWAInstallButton');
    expect(headerSource).not.toContain('PWAInstallGuideModal');
  });
});
