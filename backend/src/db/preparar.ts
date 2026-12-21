/**
 * Prepara la base: aplica las migraciones y, si está vacía, carga el paquete.
 *   npm run db:preparar              → migra y carga si hace falta
 *   npm run db:preparar -- --reiniciar → borra todo y vuelve a cargar
 */
import { crearPool } from './conexion.js';
import { migrar } from './migrar.js';
import { estaVacia, reiniciar, sembrar } from './sembrar.js';

const pool = crearPool();
try {
  const aplicadas = await migrar(pool);
  console.log(
    aplicadas.length
      ? `Migraciones aplicadas: ${aplicadas.join(', ')}`
      : 'Esquema al día.',
  );

  if (process.argv.includes('--reiniciar')) {
    await reiniciar(pool);
    console.log('Base reiniciada con el paquete de datos.');
  } else if (await estaVacia(pool)) {
    await sembrar(pool);
    console.log('Paquete de datos cargado.');
  } else {
    console.log('La base ya tiene datos; no se recargó.');
  }
} finally {
  await pool.end();
}
