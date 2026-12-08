import { describe, it, expect, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { classifyPath } from '../../src/lib/session';

// Review #16: an installable app and a friendly offline page. These pin what a browser needs from the files, and what the
// service worker does and, above all, never does.

const read = (path: string) => readFileSync(path, 'utf8');
const manifest = JSON.parse(read('public/manifest.webmanifest'));
const bg = read('src/styles/tokens.css').match(/--bg:\s*([^;]+);/)![1].trim();

/** A PNG's width and height, read from its header. */
function pngSize(path: string): [number, number] {
  const bytes = readFileSync(path);
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

describe('the web manifest', () => {
  it('names the app, opens it at Home, and wears the page colours', () => {
    expect(manifest).toMatchObject({ name: 'Kaboom', short_name: 'Kaboom', start_url: '/', scope: '/', display: 'standalone' });
    expect(manifest.background_color.toUpperCase()).toBe(bg.toUpperCase());
    expect(manifest.theme_color.toUpperCase()).toBe(bg.toUpperCase());
    // The tab bar colour in the page head says the same.
    expect(read('src/components/BaseHead.astro')).toContain(`<meta name="theme-color" content="${bg}"`);
  });

  it('has the icons a browser asks for before it offers to install: 192 and 512, and a maskable one', () => {
    const icons: { src: string; sizes: string; type: string; purpose: string }[] = manifest.icons;
    const has = (size: string, purpose: string) => icons.some(icon => icon.sizes === size && icon.purpose === purpose);
    expect(has('192x192', 'any')).toBe(true);
    expect(has('512x512', 'any')).toBe(true);
    expect(has('512x512', 'maskable')).toBe(true);
    for (const icon of icons) {
      const file = `public${icon.src}`;
      expect(existsSync(file), file).toBe(true);
      expect(icon.type).toBe('image/png');
      expect(pngSize(file).join('x'), file).toBe(icon.sizes);
    }
  });

  it('sends its shortcuts to pages that exist, behind sign-in', () => {
    for (const { name, url } of manifest.shortcuts as { name: string; url: string }[]) {
      expect(name.length).toBeGreaterThan(0);
      expect(classifyPath(url), url).toBe('private');
      const page = url === '/activity' ? 'src/pages/activity.astro' : `src/pages${url}.astro`;
      expect(existsSync(page), page).toBe(true);
    }
  });

  it('is linked from every page, with a touch icon for iPhones, and all of it opens without signing in', () => {
    const head = read('src/components/BaseHead.astro');
    expect(head).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(head).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" />');
    expect(pngSize('public/apple-touch-icon.png')).toEqual([180, 180]);
    const open = ['/manifest.webmanifest', '/sw.js', '/offline.html', '/apple-touch-icon.png', ...manifest.icons.map((icon: { src: string }) => icon.src)];
    for (const path of open) expect(classifyPath(path), path).toBe('asset');
  });
});

describe('the offline page', () => {
  const page = read('public/offline.html');

  it('says what happened and offers another try', () => {
    expect(page).toContain("<h1>You're offline</h1>");
    expect(page).toMatch(/<button[^>]*onclick="location\.reload\(\)"[^>]*>Try again<\/button>/);
    expect(page).toContain('<meta name="robots" content="noindex" />');
  });

  it("wears the site's colours, in light and in dark", () => {
    const tokens = read('src/styles/tokens.css');
    const dark = tokens.slice(tokens.indexOf(':root[data-theme="dark"]'));
    for (const name of ['--bg', '--ink', '--body-text', '--strong', '--on-strong', '--focus']) {
      const light = tokens.match(new RegExp(`${name}:\\s*([^;]+);`))![1].trim();
      const turned = dark.match(new RegExp(`${name}:\\s*([^;]+);`))![1].trim();
      expect(page, name).toContain(`${name}: ${light}`);
      expect(page, name).toContain(`${name}: ${turned}`);
    }
    expect(page).toContain('<meta name="color-scheme" content="light dark" />');
  });

  it('follows the light or dark choice made on the site, and the device until one is made', () => {
    expect(page).toContain("localStorage.getItem('theme')");
    expect(page).toContain('dataset.theme');
    expect(page).toContain(':root[data-theme="dark"]');
    expect(page).toMatch(/@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme\]\)/);
  });

  it('stands on its own: nothing it needs is anywhere but in the file', () => {
    expect(page).not.toMatch(/<link[^>]+rel="stylesheet"/);
    expect(page).not.toMatch(/<script[^>]+src=/);
    expect(page).not.toMatch(/<img/);
    expect(page).not.toMatch(/url\(/);
  });
});

/** Loads public/sw.js into a bare environment with a fake network and fake caches, and returns the handlers it registered. */
function loadWorker(network: (request: unknown) => Promise<Response>, kept: Record<string, string[]> = {}) {
  const handlers: Record<string, (event: any) => void> = {};
  const caches = new Map<string, Map<string, Response>>(Object.entries(kept).map(([name, urls]) => [name, new Map(urls.map(url => [url, new Response(`kept ${url}`)]))]));
  const puts: string[] = [];
  const cacheStorage = {
    async open(name: string) {
      if (!caches.has(name)) caches.set(name, new Map());
      const cache = caches.get(name)!;
      return {
        async addAll(urls: string[]) {
          for (const url of urls) { cache.set(url, await network({ url, mode: 'no-cors', method: 'GET' })); puts.push(url); }
        },
        async put(url: string) { puts.push(url); },
      };
    },
    async keys() { return [...caches.keys()]; },
    async delete(name: string) { return caches.delete(name); },
    async match(url: string) {
      for (const cache of caches.values()) if (cache.has(url)) return cache.get(url)!.clone();
      return undefined;
    },
  };
  const self = {
    addEventListener: (type: string, handler: (event: any) => void) => { handlers[type] = handler; },
    skipWaiting: vi.fn(async () => undefined),
    clients: { claim: vi.fn(async () => undefined) },
  };
  vm.runInNewContext(read('public/sw.js'), { self, caches: cacheStorage, fetch: network, Response });
  const lifecycle = async (type: 'install' | 'activate') => {
    const waits: Promise<unknown>[] = [];
    handlers[type]({ waitUntil: (work: Promise<unknown>) => waits.push(work) });
    await Promise.all(waits);
  };
  /** Sends a request through the worker: what it answered, or null when it left the request to the browser. */
  const request = async (init: { mode: string; method: string; url?: string }): Promise<Response | null> => {
    const sent: { answer: Promise<Response> | null } = { answer: null };
    handlers.fetch({ request: { url: 'http://localhost/events', ...init }, respondWith: (promise: Promise<Response>) => { sent.answer = promise; } });
    return sent.answer ? await sent.answer : null;
  };
  return { caches, puts, self, lifecycle, request };
}

describe('the service worker', () => {
  const online = async (request: any) => new Response(`network ${request.url}`);
  const offline = async () => { throw new TypeError('Failed to fetch'); };

  it('keeps the offline page when it is installed, and nothing else', async () => {
    const worker = loadWorker(online);
    await worker.lifecycle('install');
    expect([...worker.caches.keys()]).toEqual(['kaboom-offline-2']);
    expect([...worker.caches.get('kaboom-offline-2')!.keys()]).toEqual(['/offline.html']);
    expect(worker.self.skipWaiting).toHaveBeenCalled();
  });

  it('drops what an older version kept, and takes over the open pages', async () => {
    const worker = loadWorker(online, { 'kaboom-offline-2': ['/offline.html'], 'old-pages': ['/events'] });
    await worker.lifecycle('activate');
    expect([...worker.caches.keys()]).toEqual(['kaboom-offline-2']);
    expect(worker.self.clients.claim).toHaveBeenCalled();
  });

  it('lets a page that loads come from the network, and keeps no copy of it', async () => {
    const worker = loadWorker(online, { 'kaboom-offline-2': ['/offline.html'] });
    const answer = await worker.request({ mode: 'navigate', method: 'GET', url: 'http://localhost/events/abc' });
    expect(await answer!.text()).toBe('network http://localhost/events/abc');
    expect(worker.puts).toEqual([]);
    expect([...worker.caches.get('kaboom-offline-2')!.keys()]).toEqual(['/offline.html']);
  });

  it('shows the offline page when a page cannot be fetched', async () => {
    const worker = loadWorker(offline, { 'kaboom-offline-2': ['/offline.html'] });
    const answer = await worker.request({ mode: 'navigate', method: 'GET' });
    expect(await answer!.text()).toBe('kept /offline.html');
  });

  it("does not hide the site's own error pages behind the offline one: a 500 is still a 500", async () => {
    const worker = loadWorker(async () => new Response('Something went wrong', { status: 500 }), { 'kaboom-offline-2': ['/offline.html'] });
    const answer = await worker.request({ mode: 'navigate', method: 'GET' });
    expect(answer!.status).toBe(500);
    expect(await answer!.text()).toBe('Something went wrong');
  });

  it('leaves everything that is not a page being opened to the browser', async () => {
    const worker = loadWorker(offline, { 'kaboom-offline-2': ['/offline.html'] });
    // A script, a photo or a background request; and a form that was sent, which the browser can bring back to what was typed.
    expect(await worker.request({ mode: 'cors', method: 'GET' })).toBeNull();
    expect(await worker.request({ mode: 'no-cors', method: 'GET' })).toBeNull();
    expect(await worker.request({ mode: 'same-origin', method: 'GET' })).toBeNull();
    expect(await worker.request({ mode: 'navigate', method: 'POST' })).toBeNull();
  });

  it('is an error, as without it, when even the offline page is gone', async () => {
    const worker = loadWorker(offline, {});
    const answer = await worker.request({ mode: 'navigate', method: 'GET' });
    expect(answer!.type).toBe('error');
  });
});
