import { useCallback, useState } from 'react';
import { api, preferredLang, type Row } from './api';

/**
 * Files the office asks for.
 *
 * A plain download link is silent: the browser writes something in a folder, the screen says nothing,
 * and the office does not know whether a file was made at all, how big it was, or where it went. Every
 * export and every template goes through here instead: the file is fetched, its real name is read from
 * the response, the browser is handed the blob, and the screen shows what was saved and how big it is.
 *
 * The file is only ever downloaded when the server really answered with one; an error (a filter the
 * server rejected, a section that is not exportable) is shown as its own message instead of saving an
 * HTML page under a `.xlsx` name.
 */
export interface Downloaded {
  /** The name the browser saved, read from `Content-Disposition`. */
  name: string;
  bytes: number;
}

const fileName = (reply: Response, fallback: string) => {
  const header = reply.headers.get('Content-Disposition') ?? '';
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  if (encoded)
    try {
      return decodeURIComponent(encoded);
    } catch {
      /* a broken header falls back to the plain name */
    }
  const plain = /filename="([^"]+)"/i.exec(header)?.[1];
  return (plain ?? fallback).replace(/["\\]/g, '');
};

/**
 * One request, one saved file, and the facts the screen needs to say so. The same request headers as
 * every other call go out, so a session or a licence that has expired fails here too — instead of
 * saving the browser's error page under a sheet's name.
 */
export async function fetchFile(url: string): Promise<Downloaded> {
  const reply = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'x-bonyaad-request': '1', 'x-bonyaad-lang': preferredLang() },
  });
  if (!reply.ok) {
    // The server answers errors as JSON; a download that failed must not be saved as a file.
    const text = await reply.text().catch(() => '');
    let said = '';
    try {
      said = JSON.parse(text).error ?? '';
    } catch {
      said = '';
    }
    throw new Error(
      said ||
        (await api<Row>(url)
          .then(() => '')
          .catch((e) => (e as Error).message)),
    );
  }
  const blob = await reply.blob();
  const name = fileName(reply, url.split('/').pop() || 'file');
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  // Revoked late enough that a slow browser has taken the file already.
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
  return { name, bytes: blob.size };
}

/**
 * The size in a line the office can read: kilobytes for a sheet, megabytes for an archive.
 *
 * Both are whole numbers — the office reads «۲ MB», not «۲.۳ MB», and every figure on a screen in
 * this programme follows the same rule. A file under a megabyte never rounds down to «0 KB».
 */
export const fileSize = (bytes: number, kb: string, mb: string) =>
  bytes >= 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024 / 1024))} ${mb}`
    : `${Math.max(1, Math.round(bytes / 1024))} ${kb}`;

/** The state a button needs while its file is being made. */
export function useDownload() {
  const [busy, setBusy] = useState('');
  const run = useCallback(async (key: string, url: string) => {
    setBusy(key);
    try {
      return await fetchFile(url);
    } finally {
      setBusy('');
    }
  }, []);
  return { busy, run };
}
