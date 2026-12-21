/**
 * Pruebas contra Postgres real: las reglas críticas también las protege la base.
 * Requiere la base levantada (docker compose up db). Ejecutar con: npm run test:db
 * Cada prueba corre dentro de una transacción que se deshace al final.
 */
import type pg from 'pg';
import { crearPool } from './conexion.js';
import { migrar } from './migrar.js';
import { reiniciar } from './sembrar.js';

let pool: pg.Pool;
let c: pg.PoolClient;

beforeAll(async () => {
  pool = crearPool();
  await migrar(pool);
  await reiniciar(pool); // parte siempre de los datos originales
});
afterAll(async () => pool.end());

beforeEach(async () => {
  c = await pool.connect();
  await c.query('BEGIN');
});
afterEach(async () => {
  await c.query('ROLLBACK');
  c.release();
});

/** Ejecuta una sentencia esperando que falle, sin abortar la transacción de la prueba. */
async function debeFallar(
  sql: string,
  params: unknown[],
  mensaje: RegExp,
): Promise<void> {
  await c.query('SAVEPOINT intento');
  await expect(c.query(sql, params)).rejects.toThrow(mensaje);
  await c.query('ROLLBACK TO SAVEPOINT intento');
}

async function crearCupoYOferta(): Promise<void> {
  await c.query(`INSERT INTO cupos_liberados (cupo_id, cita_origen_id, centro_id, especialidad_codigo, fecha_hora, duracion_min, profesional_id, box, liberado_en)
    SELECT 'CUP-T', cita_id, centro_id, especialidad_codigo, fecha_hora, duracion_min, profesional_id, box, '2026-12-16 12:00' FROM citas WHERE cita_id = 'CIT-0068'`);
  await c.query(
    `INSERT INTO ofertas (cupo_id, paciente_id, ofrecida_en) VALUES ('CUP-T', 'PAC-022', '2026-12-16 12:00')`,
  );
}

describe('Protecciones en la base de datos', () => {
  it('carga el paquete completo', async () => {
    const { rows } = await c.query(`SELECT
      (SELECT count(*) FROM citas)::int AS citas,
      (SELECT count(*) FROM lista_espera)::int AS espera,
      (SELECT count(*) FROM historial_asistencia)::int AS historial`);
    expect(rows[0]).toEqual({ citas: 153, espera: 40, historial: 396 });
  });

  it('R6: rechaza una cita que se cruza en el mismo box', async () => {
    await debeFallar(
      `INSERT INTO citas (cita_id, fecha_hora, duracion_min, profesional_id, box, centro_id, especialidad_codigo, tipo_consulta_codigo, paciente_id, estado)
       VALUES ('CIT-X', '2026-12-17 10:15', 30, 'PROF-09', 'B1', 'CEN-01', 3, 1, 'PAC-014', 'agendada')`,
      [],
      /box_sin_choque/,
    );
  });

  it('R6: permite reutilizar el box si la cita original se canceló', async () => {
    await c.query(
      `UPDATE citas SET estado = 'cancelada' WHERE cita_id = 'CIT-0068'`,
    );
    await c.query(`INSERT INTO citas (cita_id, fecha_hora, duracion_min, profesional_id, box, centro_id, especialidad_codigo, tipo_consulta_codigo, paciente_id, estado)
       VALUES ('CIT-X', '2026-12-17 10:00', 30, 'PROF-01', 'B1', 'CEN-01', 3, 1, 'PAC-022', 'agendada')`);
  });

  it('R1: rechaza un estado que no existe', async () => {
    await debeFallar(
      `UPDATE citas SET estado = 'perdida' WHERE cita_id = 'CIT-0068'`,
      [],
      /citas_estado_check/,
    );
  });

  it('R5: una sola oferta pendiente por cupo', async () => {
    await crearCupoYOferta();
    await debeFallar(
      `INSERT INTO ofertas (cupo_id, paciente_id, ofrecida_en) VALUES ('CUP-T', 'PAC-014', '2026-12-16 12:01')`,
      [],
      /una_pendiente_por_cupo/,
    );
  });

  it('R5: la respuesta se registra una vez y la oferta no se borra', async () => {
    await crearCupoYOferta();
    await c.query(
      `UPDATE ofertas SET respuesta = 'rechaza', respondida_en = '2026-12-16 12:05' WHERE cupo_id = 'CUP-T'`,
    );
    await debeFallar(
      `UPDATE ofertas SET respuesta = 'acepta' WHERE cupo_id = 'CUP-T'`,
      [],
      /ya tiene respuesta/,
    );
    await debeFallar(
      `DELETE FROM ofertas WHERE cupo_id = 'CUP-T'`,
      [],
      /no se pueden borrar/,
    );
  });

  it('R5: no se ofrece dos veces el mismo cupo a la misma persona', async () => {
    await crearCupoYOferta();
    await c.query(
      `UPDATE ofertas SET respuesta = 'no_contesta', respondida_en = '2026-12-16 12:30' WHERE cupo_id = 'CUP-T'`,
    );
    await debeFallar(
      `INSERT INTO ofertas (cupo_id, paciente_id, ofrecida_en) VALUES ('CUP-T', 'PAC-022', '2026-12-16 12:31')`,
      [],
      /ofertas_cupo_id_paciente_id_key/,
    );
  });

  it('R3: la lista de espera se lee con el índice de orden, sin ordenar toda la tabla', async () => {
    await c.query('SET LOCAL enable_seqscan = off'); // con 40 filas Postgres preferiría leer todo
    const { rows } = await c.query(`EXPLAIN SELECT paciente_id FROM lista_espera
      WHERE especialidad_codigo = 3 AND centro_id = 'CEN-01' AND estado = 'esperando'
      ORDER BY prioridad_rango, fecha_ingreso, paciente_id LIMIT 5`);
    const plan = rows.map((r) => r['QUERY PLAN']).join('\n');
    expect(plan).toContain('lista_espera_orden');
    expect(plan).not.toMatch(/\bSort\b/);
  });
});
