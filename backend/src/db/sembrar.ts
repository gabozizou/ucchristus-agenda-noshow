import type pg from 'pg';
import {
  cargarPaquete,
  type PaqueteDatos,
} from '../agenda/datos/cargar-paquete.js';
import { enTransaccion } from './conexion.js';

/** Hora simulada inicial y fecha de referencia, según el LEEME del paquete. */
export const AHORA_INICIAL = '2026-12-16 12:00';
export const FECHA_REFERENCIA = '2026-12-16';

async function insertarFilas(
  c: pg.PoolClient,
  tabla: string,
  columnas: string[],
  filas: unknown[][],
): Promise<void> {
  if (filas.length === 0) return;
  const valores: unknown[] = [];
  const marcadores = filas.map((fila) => {
    const base = valores.length;
    valores.push(...fila);
    return `(${fila.map((_, i) => `$${base + i + 1}`).join(', ')})`;
  });
  await c.query(
    `INSERT INTO ${tabla} (${columnas.join(', ')}) VALUES ${marcadores.join(', ')}`,
    valores,
  );
}

/**
 * Carga el paquete en una base vacía. Las 5 citas que ya vienen canceladas no
 * generan cupo: no sabemos a qué hora se cancelaron, así que no se puede aplicar R2.
 */
export async function sembrar(
  pool: pg.Pool,
  paquete: PaqueteDatos = cargarPaquete(),
): Promise<void> {
  await enTransaccion(pool, async (c) => {
    await insertarFilas(
      c,
      'centros',
      ['centro_id', 'nombre', 'codigo_deis', 'region_codigo', 'comuna_codigo'],
      paquete.centros.map((x) => [
        x.centroId,
        x.nombre,
        x.codigoDeis,
        x.regionCodigo,
        x.comunaCodigo,
      ]),
    );

    await insertarFilas(
      c,
      'especialidades',
      ['codigo', 'nombre_oficial'],
      paquete.especialidades.map((e) => [e.codigo, e.valor]),
    );

    await insertarFilas(
      c,
      'pacientes',
      ['paciente_id', 'tipo_identificador'],
      paquete.pacientes.map((x) => [x.pacienteId, x.tipoIdentificador]),
    );

    await insertarFilas(
      c,
      'citas',
      [
        'cita_id',
        'fecha_hora',
        'duracion_min',
        'profesional_id',
        'box',
        'centro_id',
        'especialidad_codigo',
        'tipo_consulta_codigo',
        'paciente_id',
        'estado',
      ],
      paquete.citas.map((x) => [
        x.citaId,
        x.fechaHora,
        x.duracionMin,
        x.profesionalId,
        x.box,
        x.centroId,
        x.especialidadCodigo,
        x.tipoConsultaCodigo,
        x.pacienteId,
        x.estado,
      ]),
    );

    await insertarFilas(
      c,
      'lista_espera',
      [
        'paciente_id',
        'especialidad_codigo',
        'prioridad',
        'fecha_ingreso',
        'centro_id',
      ],
      paquete.listaEspera.map((e) => [
        e.pacienteId,
        e.especialidadCodigo,
        e.prioridad,
        e.fechaIngreso,
        e.centroId,
      ]),
    );

    await insertarFilas(
      c,
      'historial_asistencia',
      ['paciente_id', 'fecha', 'estado_final'],
      paquete.historial.map((h) => [h.pacienteId, h.fecha, h.estadoFinal]),
    );

    await insertarFilas(
      c,
      'configuracion',
      ['clave', 'valor'],
      [
        ['ahora', AHORA_INICIAL],
        ['fecha_referencia', FECHA_REFERENCIA],
      ],
    );
  });
}

/** Deja la base como recién cargada: útil para repetir la demo desde cero. */
export async function reiniciar(pool: pg.Pool): Promise<void> {
  // TRUNCATE no dispara el trigger que protege las ofertas: es un reinicio
  // administrativo de la demo, no una operación de la secretaria.
  await pool.query(`TRUNCATE recordatorios, ofertas, cupos_liberados, eventos_cita, citas, lista_espera,
    historial_asistencia, pacientes, especialidades, centros, configuracion RESTART IDENTITY CASCADE`);
  await sembrar(pool);
}

export async function estaVacia(pool: pg.Pool): Promise<boolean> {
  const { rows } = await pool.query<{ n: string }>(
    'SELECT count(*) AS n FROM citas',
  );
  return rows[0].n === '0';
}
