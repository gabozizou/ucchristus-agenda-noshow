import pg from 'pg';

// Las columnas timestamp (sin zona) y date se leen como texto, tal cual están
// guardadas. Así 10:00 sigue siendo 10:00 sin importar la zona del servidor.
pg.types.setTypeParser(1114, (v) => v.slice(0, 16)); // timestamp → "AAAA-MM-DD HH:mm"
pg.types.setTypeParser(1082, (v) => v); // date → "AAAA-MM-DD"

export const URL_POR_DEFECTO = 'postgres://noshow:noshow@localhost:5432/noshow';

export function crearPool(
  url = process.env.DATABASE_URL ?? URL_POR_DEFECTO,
): pg.Pool {
  return new pg.Pool({ connectionString: url, max: 10 });
}

/** Ejecuta `trabajo` dentro de una transacción; si algo falla, se deshace todo. */
export async function enTransaccion<T>(
  pool: pg.Pool,
  trabajo: (cliente: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await trabajo(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (error) {
    await cliente.query('ROLLBACK');
    throw error;
  } finally {
    cliente.release();
  }
}
