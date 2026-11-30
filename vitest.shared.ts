import { fileURLToPath } from 'node:url';

// ビルド前でも core を src から解決する
export const coreAlias = {
  // 別名は文字列の前方一致なので、具体的なサブパスを先に置く(後ろだと src/index.ts/bot-drawings になる)
  '@doodle-nearby/core/bot-drawings': fileURLToPath(
    new URL('./packages/core/src/bot-drawings/index.ts', import.meta.url),
  ),
  '@doodle-nearby/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
};
