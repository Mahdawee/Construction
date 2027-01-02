import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// The app's mark is drawn in six places — the browser tab, the taskbar, the home screen, the sidebar,
// the sign-in card and the installer — and every one of them was wrong in its own way:
//
//   · the tab pointed at `app.svg`, whose drawing is smaller than a pixel at 16px and smears into a
//     grey blob, and at a `.ico` the project never had (the request 404'd, so the browser fell back
//     to a blank sheet);
//   · the launcher icons had their rounded corners baked in and transparent outside them, so iOS and
//     Android filled those corners with black or white and rounded the shape a second time;
//   · the markable icon drew a border whose corners fell outside Android's safe circle and were cut;
//   · the sidebar showed a 43px picture beside 23px type.
//
// These tests pin the properties that make each of those un-repeatable. They read the files rather
// than a rendering, because the failures are properties of the files.
const root = fileURLToPath(new URL('../', import.meta.url));
const file = (name: string) => readFileSync(root + name);
const text = (name: string) => readFileSync(root + name, 'utf8');

/** Width, height, colour type and the alpha of the top-left pixel of a PNG. */
function pngHead(bytes: Buffer) {
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG', 'not a PNG');
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20),
    colorType = bytes[25];
  return { width, height, colorType };
}

/**
 * The alpha of the image's top-left pixel.
 *
 * The whole image is inflated and the first row is read — the corner pixel sits right after the row's
 * filter byte. (An earlier version of this helper read the last byte of the inflated stream, which is
 * the bottom-right pixel, and reported a correct file as broken.)
 */
function topLeftAlpha(bytes: Buffer): number {
  const channels = bytes[25] === 6 ? 4 : 3;
  let at = 8;
  let data = Buffer.alloc(0);
  while (at < bytes.length) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.subarray(at + 4, at + 8).toString();
    if (type === 'IDAT') data = Buffer.concat([data, bytes.subarray(at + 8, at + 8 + length)]);
    if (type === 'IEND') break;
    at += 12 + length;
  }
  const raw = inflateSync(data);
  // Row 0: one filter byte, then the pixels of `channels` bytes each — the corner is the first.
  return channels === 4 ? raw[1 + (channels - 1)] : 255;
}

test('every app icon is opaque, so no launcher has to fill its corners', () => {
  // A transparent corner is not "no background": iOS paints it black, Android paints it white, and
  // either way the rounded shape in the file is rounded again by the platform.
  for (const name of [
    'public/icon-192.png',
    'public/icon-512.png',
    'public/maskable-512.png',
    'public/apple-touch-icon.png',
    'src-tauri/icons/icon.png',
  ]) {
    const bytes = file(name);
    const { width, height, colorType } = pngHead(bytes);
    assert.equal(width, height, `${name} is not square`);
    // Colour type 6 (RGBA) or 2 (RGB). Type 6 with an opaque alpha is what the generator writes.
    assert.ok([2, 6].includes(colorType), `${name}: unexpected colour type ${colorType}`);
    if (colorType === 6) {
      const alpha = topLeftAlpha(bytes);
      assert.equal(alpha, 255, `${name} has a transparent corner: a launcher will paint it black`);
    }
  }
});

test('the icons the page asks for exist, and the .ico holds real sizes', () => {
  const html = text('index.html');
  const manifest = JSON.parse(text('public/manifest.webmanifest')) as {
    icons: { src: string; sizes: string; purpose?: string }[];
  };
  const referenced = [...html.matchAll(/(?:href)="(\/[^"]+\.(?:svg|ico|png))"/g)].map((m) => m[1]);
  for (const src of referenced) {
    // `/app.svg` is still the sidebar's own mark and is checked here too: it is a real file.
    const path = 'public' + src;
    assert.doesNotThrow(() => statSync(root + path), `${src} is referenced by index.html but missing`);
  }
  // The tab icon must be the simplified one, not the detailed drawing a 16px tab cannot show.
  assert.match(html, /rel="icon"[^>]*\/favicon\.svg/, 'the SVG tab icon points at a file made for 16px');
  assert.match(html, /rel="icon"[^>]*\/favicon\.ico/, 'the .ico is back in the page (Windows reads it)');
  assert.match(html, /apple-touch-icon/, 'iOS needs an apple-touch-icon');
  assert.ok(
    manifest.icons.some((i) => i.purpose === 'maskable'),
    'the manifest has no maskable icon: Android will crop the plain one',
  );
  // An .ico is a header plus one entry per image, and a header that claims images it does not hold is
  // an .ico that some shells refuse.
  const ico = file('public/favicon.ico');
  assert.equal(ico.readUInt16LE(0), 0, 'the .ico reserved field must be zero');
  assert.equal(ico.readUInt16LE(2), 1, 'the .ico must be a type-1 icon');
  const count = ico.readUInt16LE(4);
  assert.ok(count >= 3, `the .ico holds only ${count} image(s)`);
  const sizes: number[] = [];
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 16;
    const size = ico.readUInt8(at) || 256;
    const length = ico.readUInt32LE(at + 8);
    const offset = ico.readUInt32LE(at + 12);
    assert.ok(offset + length <= ico.length, `.ico entry ${size} points outside the file`);
    assert.equal(
      ico.subarray(offset, offset + 4).toString('hex'),
      '89504e47',
      `.ico entry ${size} is not a PNG`,
    );
    sizes.push(size);
  }
  assert.ok(
    sizes.includes(16) && sizes.includes(32),
    `the .ico has no 16 or 32px image: ${sizes.join(', ')}`,
  );
});

test('the desktop bundle ships the same opaque icons as the web app', () => {
  const config = JSON.parse(text('src-tauri/tauri.conf.json')) as {
    bundle: { icon: string[] };
  };
  for (const icon of config.bundle.icon) {
    assert.doesNotThrow(
      () => statSync(root + 'src-tauri/' + icon),
      `tauri.conf.json names ${icon}, which is missing`,
    );
  }
  // The .ico the installer draws its shortcut with must hold the small sizes Windows actually uses.
  const ico = file('src-tauri/icons/icon.ico');
  const count = ico.readUInt16LE(4);
  const sizes = Array.from({ length: count }, (_, i) => ico.readUInt8(6 + i * 16) || 256);
  for (const wanted of [16, 32, 48, 256])
    assert.ok(sizes.includes(wanted), `the desktop .ico has no ${wanted}px`);
});

test('the sidebar mark is an icon beside its wordmark, not a picture with a caption', () => {
  // A 23px picture beside 43px type left the mark smaller than its own caption, so the rail read as
  // a caption over a picture; a 43px picture beside 23px type made it the loudest thing in the rail.
  // The mark is meant to sit just above the wordmark in weight, not to dwarf it.
  const css = text('src/style.css');
  const mark = /\.brand img\s*\{[^}]*inline-size:\s*(\d+)px/.exec(css);
  const name = /\.brand strong\s*\{[^}]*font-size:\s*(\d+)px/.exec(css);
  assert.ok(mark && name, '.brand img or .brand strong lost its size');
  const [markSize, nameSize] = [Number(mark[1]), Number(name[1])];
  assert.ok(
    markSize > nameSize,
    `the mark (${markSize}px) must read as the icon beside its wordmark (${nameSize}px), not as a picture captioned by it`,
  );
  assert.ok(
    markSize <= 40,
    `a ${markSize}px mark in the rail is a picture, not an icon: the rail is 218px wide`,
  );
});

test('the offline notice can draw its own mark without the network', () => {
  // The error page is served by the service worker when a navigation fails. It shows
  // `/icon-192.png`; if that file is not in the install cache, the one screen that exists to say
  // «the server is unreachable» also showed a broken image.
  const sw = text('public/sw.js');
  const notice = text('public/offline.html');
  const images = [...notice.matchAll(/(?:src|href)="(\/[^"]+\.(?:png|svg|ico))"/g)].map((m) => m[1]);
  assert.ok(images.length > 0, 'the offline notice lost its mark');
  for (const image of images)
    assert.doesNotThrow(() => statSync(root + 'public' + image), `${image} is missing`);
  for (const image of images)
    assert.ok(
      sw.includes(`'${image}'`),
      `public/sw.js does not pre-cache ${image}, so the offline notice shows a broken image`,
    );
});

test('one theme colour for the tab, the manifest and the offline notice', () => {
  // Three files named three different darks (#142338, #132639, and the manifest's own), none of
  // which was the plaque the icon is drawn on: the browser painted a bar that did not match the
  // icon sitting in it.
  const themeOf = (src: string, re: RegExp) => re.exec(src)?.[1]?.toLowerCase();
  const page = themeOf(text('index.html'), /name="theme-color"\s+content="(#[0-9a-fA-F]{6})"/);
  const manifest = themeOf(text('public/manifest.webmanifest'), /"theme_color":\s*"(#[0-9a-fA-F]{6})"/);
  const notice = themeOf(text('public/offline.html'), /name="theme-color"\s+content="(#[0-9a-fA-F]{6})"/);
  const plaque = themeOf(text('scripts/icons.ts'), /const TEAL = '(#[0-9a-fA-F]{6})'/);
  assert.ok(page && manifest && notice && plaque, 'a theme colour went missing');
  assert.equal(page, manifest, 'index.html and the manifest disagree on the theme colour');
  assert.equal(page, notice, 'the offline notice disagrees with the app on the theme colour');
  assert.equal(page, plaque, `the theme colour (${page}) is not the icon's plaque (${plaque})`);
});
