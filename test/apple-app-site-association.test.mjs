import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { URL as NodeURL, fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

// See test/redirects.test.mjs: jsdom shadows the global `URL`.
const root = resolve(fileURLToPath(new NodeURL('..', import.meta.url)));
const raw = readFileSync(resolve(root, '.well-known/apple-app-site-association'), 'utf8');

describe('.well-known/apple-app-site-association', () => {
  test('is valid JSON', () => {
    expect(() => JSON.parse(raw)).not.toThrow();
  });

  // The wallet passkey RP ID lives on passkey.wallet.dfx.swiss (DFXswiss/intern#363);
  // listing the wallet on the apex would let every *.dfx.swiss page reach it.
  test('does not list the wallet app', () => {
    expect(raw).not.toContain('wallet.dfx.swiss');
  });
});
