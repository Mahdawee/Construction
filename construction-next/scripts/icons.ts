/**
 * Draws every icon the product uses, from the two SVG sources in `public/`.
 *
 *   node --import tsx scripts/icons.ts
 *
 * Why a script rather than six binaries kept by hand: the same mark is drawn in six places — the
 * browser tab, the taskbar, the home screen, the sidebar, the sign-in card and the installer — and
 * each one has its own rules. A tab draws at 16px, where the detailed drawing is smaller than a
 * pixel and smears into a grey blob; a launcher rounds the square itself, so a rounded corner baked
 * into the file is rounded twice, and a transparent corner is filled with black by iOS and white by
 * Android; a maskable icon is cropped to a circle of 80% of the canvas, so anything drawn outside that
 * circle is cut off. Those rules are written once, here, instead of being remembered at each file.
 *
 * The output is deterministic: the same sources produce byte-identical icons, so a rebuilt file is a
 * real change and not noise in the diff.
 */
import { Resvg } from '@resvg/resvg-js';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (name: string) => readFileSync(root + name, 'utf8');
const write = (name: string, bytes: Buffer) => writeFileSync(root + name, bytes);

/** The app's own teal, the colour both source files use for their background. */
const TEAL = '#1b4e55';

/**
 * The detailed mark without its own frame: the rounded background becomes each icon's square, and the
 * hairline border inside it is dropped because the scaling below pushes it past the edge and leaves
 * cut-off arcs in the corners.
 */
function markBody(svg: string) {
  return svg
    .replace(/^[\s\S]*?<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .replace(/<rect width="512"[^>]*\/>/, '')
    .replace(/<rect x="17"[^>]*\/>/, '');
}

/** The mark on an opaque square, scaled about the centre. */
function mark(svg: string, size: number, scale: number) {
  const body = markBody(svg);
  return new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
      <rect width="512" height="512" fill="${TEAL}"/>
      <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${body}</g>
    </svg>`,
    { fitTo: { mode: 'width', value: size } },
  )
    .render()
    .asPng();
}

/** An ICO: a directory of entries, each a PNG. Legal since Vista and read by every current shell. */
function ico(images: { size: number; data: Buffer }[]) {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  const bodies: Buffer[] = [];
  images.forEach(({ size, data }, i) => {
    const at = 6 + i * 16;
    header.writeUInt8(size >= 256 ? 0 : size, at);
    header.writeUInt8(size >= 256 ? 0 : size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
    bodies.push(data);
  });
  return Buffer.concat([header, ...bodies]);
}

const detailed = read('public/app.svg');
const simple = read('public/favicon.svg');

// Launcher and home-screen icons: opaque, and drawn larger than the tab's because the launcher shows
// them whole. The maskable one is small enough that Android's circular crop cannot touch it.
write('public/icon-192.png', mark(detailed, 192, 1.02));
write('public/icon-512.png', mark(detailed, 512, 1.02));
write('public/maskable-512.png', mark(detailed, 512, 0.72));
write('public/apple-touch-icon.png', mark(detailed, 180, 0.92));

// The desktop bundle: the window, the taskbar and the installer's shortcut.
write('src-tauri/icons/icon.png', mark(detailed, 512, 1.02));
write(
  'src-tauri/icons/icon.ico',
  ico(
    [16, 24, 32, 48, 64, 128, 256].map((size) => ({
      size,
      // The two smallest sizes need the mark a little larger to keep the same visual weight.
      data: mark(detailed, size, size <= 32 ? 1.35 : 1.02),
    })),
  ),
);

// The tab: every size rendered from the simplified silhouette, never downscaled from the detailed one.
const tab = (size: number) => new Resvg(simple, { fitTo: { mode: 'width', value: size } }).render().asPng();
write('public/favicon.ico', ico([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, data: tab(size) }))));

console.log('icons written');
