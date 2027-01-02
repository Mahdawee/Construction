import { BRAND } from '../shared/brand';

/**
 * Two files of the built website carry the product's name, and both are read before any script runs:
 * the home-screen manifest (the label under the icon) and the offline notice (drawn by the service
 * worker when the server cannot be reached). A permanent rename rewrites them with `npm run brand`;
 * an office that chose its own name cannot, because those files are static — so they are served
 * through here instead, with the built-in name swapped for the office's.
 *
 * The swap is exact: the built files carry the name as `BRAND` spells it (the build and `scripts/brand.ts`
 * keep them in step, which the brand test checks), and only that word is replaced — never a cookie
 * name, a cache key or the `.bonyaad-license` extension the notice does not mention anyway.
 */

/** Every built-in spelling of the name, longest first so a longer form is never half-replaced. */
const BUILT_IN = [...new Set([BRAND.name.fa, BRAND.name.ps, BRAND.name.en])].sort(
  (a, b) => b.length - a.length,
);

/** The name as it may safely sit inside a JSON string value. */
const forJson = (name: string) => JSON.stringify(name).slice(1, -1);
/** The name as it may safely sit inside HTML text (it holds no tags or quotes of its own). */
const forHtml = (name: string) => name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function renameManifest(text: string, name: string | null): string {
  if (!name) return text;
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return text;
  }
  const swap = (value: string) => {
    let out = value;
    for (const built of BUILT_IN) out = out.split(built).join(forJson(name));
    return out;
  };
  for (const key of ['name', 'short_name', 'description'] as const)
    if (typeof json[key] === 'string') json[key] = swap(json[key] as string);
  // Re-emitted rather than patched: the built file is JSON, and a manifest is read as JSON.
  return JSON.stringify(json, null, 2) + '\n';
}

export function renameOfflineNotice(text: string, name: string | null): string {
  if (!name) return text;
  // Only text and attribute values are touched, and the name holds neither `"` nor `<`: the file's
  // tags, its styles and its cache references are byte-for-byte what the build wrote.
  const safe = forHtml(name);
  let out = text;
  for (const built of BUILT_IN) out = out.split(built).join(safe);
  return out;
}
