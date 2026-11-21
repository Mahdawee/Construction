import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// Every semantic colour in the app is a token: a wash, the ink that sits on it, the ink for an icon
// on a chip. The point of a token is that each theme can answer with its own value, and the point of
// that is contrast. This test reads the three theme blocks straight out of the stylesheet and holds
// them to WCAG AA, so a colour added to one theme alone cannot quietly become unreadable in another.
//
// It caught real bugs when it was written: the dark theme inherited the light theme's reds and
// greens, so an error message on a dark panel measured 1.98:1 — present in the DOM, invisible on the
// screen. Nothing in the markup or in the type checker notices that; this does.

const css = readFileSync(fileURLToPath(new URL('../src/style.css', import.meta.url)), 'utf8');

/** The custom properties declared directly in one rule, keyed with their leading `--`. */
function tokensIn(selector: string): Record<string, string> {
  const at = css.indexOf(selector + ' {');
  assert.ok(at >= 0, `style.css no longer has the rule \`${selector}\``);
  const open = css.indexOf('{', at);
  // Close of a top-level declaration block: a newline followed by `}`. The blocks never nest.
  const close = css.indexOf('\n}', open);
  const body = css.slice(open + 1, close);
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

const light = tokensIn(':root');
const daylight = tokensIn(":root[data-theme='daylight']");
const dark = tokensIn(":root[data-theme='dark']");

const ACCENTS = ['emerald', 'azure', 'amber', 'violet'];
const THEMES = { light, daylight, dark } as const;

/** The effective token set for one theme and accent, following the real cascade. */
function resolve(theme: keyof typeof THEMES, accent: string): Record<string, string> {
  const accentRule =
    theme === 'light'
      ? `:root[data-accent='${accent}']`
      : `:root[data-theme='${theme}'][data-accent='${accent}']`;
  return { ...light, ...THEMES[theme], ...tokensIn(accentRule) };
}

/** WCAG relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
  assert.match(hex, /^#[0-9a-fA-F]{6}$/, `expected a six-digit hex colour, got "${hex}"`);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255);
  const channel = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function ratio(ink: string, wash: string): number {
  const [hi, lo] = [luminance(ink), luminance(wash)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

/** label, ink token, wash token, and the floor: 4.5 for text, 3 for a large mark or an icon. */
const PAIRS: [string, string, string, number][] = [
  ['body text on the page', '--ink', '--surface', 4.5],
  ['muted caption on a panel', '--muted', '--surface', 4.5],
  ['muted caption on the canvas', '--muted', '--canvas', 4.5],
  ['a field placeholder', '--placeholder', '--surface', 4.5],
  ['an error message on its wash', '--danger-ink', '--danger-soft', 4.5],
  ['a warning on its wash', '--warn-ink', '--warn-soft', 4.5],
  ['a confirmation on its wash', '--ok-ink', '--ok-soft', 4.5],
  ['an error on a plain panel', '--danger', '--surface', 4.5],
  ['an icon on the blue chip', '--chip-blue-ink', '--chip-blue', 3],
  ['an icon on the green chip', '--chip-green-ink', '--chip-green', 3],
  ['an icon on the violet chip', '--chip-violet-ink', '--chip-violet', 3],
  ['an icon on the amber chip', '--chip-amber-ink', '--chip-amber', 3],
  ['an icon on the grey chip', '--chip-grey-ink', '--chip-grey', 3],
  ['a holiday date', '--mark-red', '--surface', 4.5],
  ['the label of a filled danger button', '--btn-danger-ink', '--btn-danger', 4.5],
  ['the label of a filled primary button', '--on-accent', '--teal', 4.5],
  ['a filled primary button on the canvas', '--teal', '--canvas', 3],
  ['the skip link over its accent fill', '--on-accent', '--accent', 4.5],
];

for (const theme of ['light', 'daylight', 'dark'] as const)
  for (const accent of ACCENTS)
    test(`colour contrast holds in ${theme} / ${accent}`, () => {
      const v = resolve(theme, accent);
      for (const [label, inkToken, washToken, floor] of PAIRS) {
        const ink = v[inkToken];
        const wash = v[washToken];
        assert.ok(ink, `${theme}/${accent} is missing ${inkToken} (${label})`);
        assert.ok(wash, `${theme}/${accent} is missing ${washToken} (${label})`);
        const got = ratio(ink, wash);
        assert.ok(
          got >= floor,
          `${theme}/${accent}: ${label} is ${got.toFixed(2)}:1, below the ${floor}:1 floor ` +
            `(${inkToken} ${ink} on ${washToken} ${wash})`,
        );
      }
    });

test('no rule paints a semantic colour as a bare hex', () => {
  // The regression this guards against is not a wrong hex: it is a hex at all. A literal red in a
  // rule is the same red in all three themes, which is exactly how the dark-theme failures happened.
  const semantic = ['#8b293a', '#9e323e', '#16644f', '#7a5313', '#1f8a70', '#8a1f2b', '#a5303b'];
  const offenders: string[] = [];
  const lines = css.split('\n');
  lines.forEach((line, i) => {
    // Token blocks are where a literal belongs; anywhere else it is a rule that cannot follow a theme.
    if (/^\s*--[\w-]+:/.test(line)) return;
    if (!/(^|[^-])color:/.test(line)) return;
    for (const hex of semantic)
      if (line.toLowerCase().includes(hex)) offenders.push(`${i + 1}: ${line.trim()}`);
  });
  assert.deepEqual(
    offenders,
    [],
    'semantic colours must come from a token, not a literal:\n' + offenders.join('\n'),
  );
});
