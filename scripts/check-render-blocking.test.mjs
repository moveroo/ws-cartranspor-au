import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

/**
 * Inspects <head> of an HTML document for render-blocking external stylesheets
 * and synchronous external scripts.
 */
export function findRenderBlockingHeadResources(html) {
  const headMatch = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
  assert.ok(headMatch, 'HTML document must contain a <head> element');

  // Exclude HTML comments and <noscript> fallbacks from render-blocking checks.
  const head = headMatch[1]
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '');

  const stylesheets = [...head.matchAll(/<link\b[^>]*>/gi)]
    .map(([tag]) => tag)
    .filter((tag) => {
      const rel = tag.match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const relValue = (rel?.[1] ?? rel?.[2] ?? rel?.[3] ?? '').toLowerCase();
      if (!relValue.split(/\s+/).includes('stylesheet')) return false;

      const media = tag.match(/\bmedia\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const mediaValue = (media?.[1] ?? media?.[2] ?? media?.[3] ?? '').trim().toLowerCase();
      if (mediaValue === 'print') return false;

      return true;
    });

  const scripts = [...head.matchAll(/<script\b[^>]*>/gi)]
    .map(([tag]) => tag)
    .filter((tag) => {
      if (!/\bsrc\s*=/i.test(tag)) return false;

      const isAsync = /(?:^|\s)async(?:\s|=|\/?>)/i.test(tag);
      const isDefer = /(?:^|\s)defer(?:\s|=|\/?>)/i.test(tag);
      const typeMatch = tag.match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const isModule =
        (typeMatch?.[1] ?? typeMatch?.[2] ?? typeMatch?.[3] ?? '').toLowerCase() === 'module';

      return !isAsync && !isDefer && !isModule;
    });

  return { stylesheets, scripts };
}

test('accepts inline styles, module scripts, async/defer scripts, and non-stylesheet links in <head>', () => {
  const html = `<!doctype html>
  <html>
    <head>
      <link rel="canonical" href="https://cartransport.au/">
      <link rel="icon" type="image/svg+xml" href="/favicon.svg">
      <style>body { color: #0f172a; }</style>
      <script>window.dataLayer = [];</script>
      <script type="module" src="/lead-attribution.js"></script>
      <script async src="https://example.invalid/async.js"></script>
      <script defer src="https://example.invalid/defer.js"></script>
    </head>
    <body></body>
  </html>`;

  const result = findRenderBlockingHeadResources(html);
  assert.deepEqual(result.stylesheets, []);
  assert.deepEqual(result.scripts, []);
});

test('detects render-blocking stylesheet links and synchronous external scripts in <head>', () => {
  const html = `<!doctype html>
  <html>
    <head>
      <link rel="stylesheet" href="/_astro/Layout.abc123.css">
      <script src="/blocking.js"></script>
    </head>
    <body></body>
  </html>`;

  const result = findRenderBlockingHeadResources(html);
  assert.equal(result.stylesheets.length, 1);
  assert.equal(result.scripts.length, 1);
});

test('built dist/index.html has zero render-blocking stylesheets and zero synchronous external scripts in <head>', (t) => {
  const distIndexPath = path.resolve(process.cwd(), 'dist', 'index.html');
  if (!existsSync(distIndexPath)) {
    t.skip('dist/index.html not built yet; run npm run build first');
    return;
  }

  const html = readFileSync(distIndexPath, 'utf8');
  const { stylesheets, scripts } = findRenderBlockingHeadResources(html);

  assert.deepEqual(
    stylesheets,
    [],
    `Expected zero render-blocking <link rel="stylesheet"> tags in <head>, found: ${stylesheets.join(', ')}`
  );
  assert.deepEqual(
    scripts,
    [],
    `Expected zero synchronous external <script src> tags in <head>, found: ${scripts.join(', ')}`
  );

  const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? '';
  assert.match(head, /<style\b[^>]*>/i, 'Expected inlined <style> tag in <head>');
});
