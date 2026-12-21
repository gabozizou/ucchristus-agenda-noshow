import { defineConfig } from 'vitest/config';

// Pruebas que necesitan Postgres levantado (docker compose up db).
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.db-spec.ts'],
    fileParallelism: false,
  },
});
