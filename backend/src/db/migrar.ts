import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type pg from 'pg';
import { enTransaccion } from './conexion.js';

export function carpetaMigraciones(): string {
  return resolve(
    process.env.MIGRACIONES_DIR ?? join(process.cwd(), 'db', 'migraciones'),
  );
}

/**
 * Aplica, en orden, los archivos .sql que aún no se han aplicado.
 * Cada archivo corre en su propia transacción y queda anotado en schema_migraciones.
 */
export async function migrar(
  pool: pg.Pool,
  carpeta = carpetaMigraciones(),
): Promise<string[]> {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migraciones (
    archivo text PRIMARY KEY,
    aplicada_en timestamptz NOT NULL DEFAULT now()
  )`);
  const { rows } = await pool.query<{ archivo: string }>(
    'SELECT archivo FROM schema_migraciones',
  );
  const aplicadas = new Set(rows.map((r) => r.archivo));

  const pendientes = readdirSync(carpeta)
    .filter((f) => f.endsWith('.sql') && !aplicadas.has(f))
    .sort();

  for (const archivo of pendientes) {
    const sql = readFileSync(join(carpeta, archivo), 'utf8');
    await enTransaccion(pool, async (c) => {
      await c.query(sql);
      await c.query('INSERT INTO schema_migraciones (archivo) VALUES ($1)', [
        archivo,
      ]);
    });
  }
  return pendientes;
}
