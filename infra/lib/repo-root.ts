import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * リポジトリのルート(package-lock.json があるディレクトリ)を、このファイルから上にたどって探す。
 * tsx(infra/lib)でも tsc の出力(infra/dist/lib)でも同じ場所を指す。
 */
export function findRepoRoot(from: string = path.dirname(fileURLToPath(import.meta.url))): string {
  let dir = from;
  for (;;) {
    if (existsSync(path.join(dir, 'package-lock.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error(`package-lock.json not found above ${from}`);
    dir = parent;
  }
}
