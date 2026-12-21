import { Inject, Injectable } from '@nestjs/common';
import type pg from 'pg';
import { PG_POOL } from '../db/db.module.js';
import type {
  Cita,
  CupoLiberado,
  EntradaListaEspera,
  EstadoCita,
  EstadoCupo,
  Oferta,
  RegistroAsistencia,
  RespuestaOferta,
} from './dominio/index.js';

/** Un pool o un cliente dentro de una transacción. */
export type Ejecutor = pg.Pool | pg.PoolClient;

export interface CitaConDetalle extends Cita {
  especialidadNombre: string;
  tipoConsultaCodigo: number;
  cupoOrigenId: string | null;
}

export interface CupoGuardado extends CupoLiberado {
  liberadoEn: string;
  estado: EstadoCupo;
  motivoPerdida: 'sin_candidatos' | 'hora_cumplida' | null;
  citaRecuperadaId: string | null;
  especialidadNombre: string;
}

const COLUMNAS_CITA = `c.cita_id AS "citaId", c.fecha_hora AS "fechaHora", c.duracion_min AS "duracionMin",
  c.profesional_id AS "profesionalId", c.box, c.centro_id AS "centroId",
  c.especialidad_codigo AS "especialidadCodigo", c.tipo_consulta_codigo AS "tipoConsultaCodigo",
  c.paciente_id AS "pacienteId", c.estado, c.cupo_origen_id AS "cupoOrigenId",
  e.nombre_oficial AS "especialidadNombre"`;

const COLUMNAS_CUPO = `u.cupo_id AS "cupoId", u.cita_origen_id AS "citaOrigenId", u.centro_id AS "centroId",
  u.especialidad_codigo AS "especialidadCodigo", u.fecha_hora AS "fechaHora", u.duracion_min AS "duracionMin",
  u.profesional_id AS "profesionalId", u.box, u.liberado_en AS "liberadoEn", u.estado,
  u.motivo_perdida AS "motivoPerdida", u.cita_recuperada_id AS "citaRecuperadaId",
  e.nombre_oficial AS "especialidadNombre"`;

const COLUMNAS_OFERTA = `o.oferta_id::text AS "ofertaId", o.cupo_id AS "cupoId", o.paciente_id AS "pacienteId",
  o.ofrecida_en AS "ofrecidaEn", o.respuesta, o.respondida_en AS "respondidaEn"`;

/**
 * Todo el SQL vive aquí. Las reglas se deciden en el dominio; el repositorio
 * solo lee y escribe. Los métodos reciben un Ejecutor para poder usarse
 * dentro de una transacción.
 */
@Injectable()
export class AgendaRepositorio {
  constructor(@Inject(PG_POOL) readonly pool: pg.Pool) {}

  // Reloj simulado ---------------------------------------------------------

  async leerConfiguracion(
    db: Ejecutor = this.pool,
  ): Promise<{ ahora: string; fechaReferencia: string }> {
    const { rows } = await db.query<{ clave: string; valor: string }>(
      'SELECT clave, valor FROM configuracion',
    );
    const conf = Object.fromEntries(rows.map((r) => [r.clave, r.valor]));
    return { ahora: conf.ahora, fechaReferencia: conf.fecha_referencia };
  }

  async guardarAhora(ahora: string, db: Ejecutor = this.pool): Promise<void> {
    await db.query(
      `UPDATE configuracion SET valor = $1 WHERE clave = 'ahora'`,
      [ahora],
    );
  }

  // Citas ------------------------------------------------------------------

  async citasDelDia(
    fecha: string,
    db: Ejecutor = this.pool,
  ): Promise<CitaConDetalle[]> {
    const { rows } = await db.query<CitaConDetalle>(
      `SELECT ${COLUMNAS_CITA} FROM citas c JOIN especialidades e ON e.codigo = c.especialidad_codigo
       WHERE c.fecha_hora::date = $1 ORDER BY c.fecha_hora, c.box, c.cita_id`,
      [fecha],
    );
    return rows;
  }

  async diasConCitas(db: Ejecutor = this.pool): Promise<string[]> {
    const { rows } = await db.query<{ dia: string }>(
      `SELECT DISTINCT fecha_hora::date AS dia FROM citas ORDER BY 1`,
    );
    return rows.map((r) => r.dia);
  }

  /** Bloquea la fila (FOR UPDATE) para que dos secretarias no la cambien a la vez. */
  async citaParaActualizar(
    citaId: string,
    db: Ejecutor,
  ): Promise<CitaConDetalle | null> {
    const { rows } = await db.query<CitaConDetalle>(
      `SELECT ${COLUMNAS_CITA} FROM citas c JOIN especialidades e ON e.codigo = c.especialidad_codigo
       WHERE c.cita_id = $1 FOR UPDATE OF c`,
      [citaId],
    );
    return rows[0] ?? null;
  }

  async actualizarEstadoCita(
    citaId: string,
    estado: EstadoCita,
    db: Ejecutor,
  ): Promise<void> {
    await db.query('UPDATE citas SET estado = $2 WHERE cita_id = $1', [
      citaId,
      estado,
    ]);
  }

  async insertarCita(
    cita: Cita & { tipoConsultaCodigo: number; cupoOrigenId: string },
    db: Ejecutor,
  ): Promise<void> {
    await db.query(
      `INSERT INTO citas (cita_id, fecha_hora, duracion_min, profesional_id, box, centro_id, especialidad_codigo,
         tipo_consulta_codigo, paciente_id, estado, cupo_origen_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        cita.citaId,
        cita.fechaHora,
        cita.duracionMin,
        cita.profesionalId,
        cita.box,
        cita.centroId,
        cita.especialidadCodigo,
        cita.tipoConsultaCodigo,
        cita.pacienteId,
        cita.estado,
        cita.cupoOrigenId,
      ],
    );
  }

  async registrarEvento(
    citaId: string,
    anterior: EstadoCita | null,
    nuevo: EstadoCita,
    ocurridoEn: string,
    liberaCupo: boolean,
    db: Ejecutor,
  ): Promise<void> {
    await db.query(
      `INSERT INTO eventos_cita (cita_id, estado_anterior, estado_nuevo, ocurrido_en, libera_cupo) VALUES ($1, $2, $3, $4, $5)`,
      [citaId, anterior, nuevo, ocurridoEn, liberaCupo],
    );
  }

  /** Citas activas de estas personas que se cruzan con un horario (para R4). */
  async citasQueSeCruzan(
    pacientes: string[],
    inicio: string,
    duracionMin: number,
    db: Ejecutor,
  ): Promise<Cita[]> {
    if (pacientes.length === 0) return [];
    const { rows } = await db.query<Cita>(
      `SELECT ${COLUMNAS_CITA} FROM citas c JOIN especialidades e ON e.codigo = c.especialidad_codigo
       WHERE c.paciente_id = ANY($1)
         AND c.estado IN ('agendada','confirmada','llego','atendida')
         AND tsrange(c.fecha_hora, c.fin) && tsrange($2::timestamp, $2::timestamp + $3 * interval '1 minute')`,
      [pacientes, inicio, duracionMin],
    );
    return rows;
  }

  /** Citas desde una hora (excluida) hasta el final de un día (incluido): ventana de recordatorios. */
  async citasEntre(
    desde: string,
    hastaDia: string,
    db: Ejecutor = this.pool,
  ): Promise<CitaConDetalle[]> {
    const { rows } = await db.query<CitaConDetalle>(
      `SELECT ${COLUMNAS_CITA} FROM citas c JOIN especialidades e ON e.codigo = c.especialidad_codigo
       WHERE c.fecha_hora > $1 AND c.fecha_hora::date <= $2 ORDER BY c.fecha_hora, c.box`,
      [desde, hastaDia],
    );
    return rows;
  }

  // Recordatorios ----------------------------------------------------------

  async recordados(
    citaIds: string[],
    db: Ejecutor = this.pool,
  ): Promise<Map<string, string>> {
    if (citaIds.length === 0) return new Map();
    const { rows } = await db.query<{ cita_id: string; recordado_en: string }>(
      'SELECT cita_id, recordado_en FROM recordatorios WHERE cita_id = ANY($1)',
      [citaIds],
    );
    return new Map(rows.map((r) => [r.cita_id, r.recordado_en]));
  }

  async marcarRecordado(
    citaId: string,
    ahora: string,
    db: Ejecutor = this.pool,
  ): Promise<void> {
    await db.query(
      'INSERT INTO recordatorios (cita_id, recordado_en) VALUES ($1, $2) ON CONFLICT (cita_id) DO NOTHING',
      [citaId, ahora],
    );
  }

  // Asistencia (R7) --------------------------------------------------------

  /**
   * Inasistencias de estas personas hasta la fecha de referencia: las del historial
   * y las que se marcan hoy en la agenda (así el riesgo se actualiza en vivo).
   */
  async inasistencias(
    pacientes: string[],
    hasta: string,
    db: Ejecutor = this.pool,
  ): Promise<RegistroAsistencia[]> {
    if (pacientes.length === 0) return [];
    const { rows } = await db.query<RegistroAsistencia>(
      `SELECT paciente_id AS "pacienteId", fecha::text AS fecha, 'no_asistio' AS "estadoFinal"
         FROM historial_asistencia
        WHERE paciente_id = ANY($1) AND estado_final = 'no_asistio' AND fecha <= $2
       UNION ALL
       SELECT paciente_id, fecha_hora::date::text, 'no_asistio'
         FROM citas
        WHERE paciente_id = ANY($1) AND estado = 'no_asistio' AND fecha_hora::date <= $2`,
      [pacientes, hasta],
    );
    return rows;
  }

  // Lista de espera --------------------------------------------------------

  /** Personas esperando esta especialidad, ya en el orden de R3 (usa el índice lista_espera_orden). */
  async listaEsperaDeEspecialidad(
    especialidadCodigo: number,
    db: Ejecutor,
  ): Promise<EntradaListaEspera[]> {
    const { rows } = await db.query<EntradaListaEspera>(
      `SELECT paciente_id AS "pacienteId", especialidad_codigo AS "especialidadCodigo", prioridad,
              fecha_ingreso AS "fechaIngreso", centro_id AS "centroId"
         FROM lista_espera
        WHERE especialidad_codigo = $1 AND estado = 'esperando'
        ORDER BY prioridad_rango, fecha_ingreso, paciente_id`,
      [especialidadCodigo],
    );
    return rows;
  }

  async marcarAsignado(
    pacienteId: string,
    especialidadCodigo: number,
    centroId: string,
    db: Ejecutor,
  ): Promise<void> {
    await db.query(
      `UPDATE lista_espera SET estado = 'asignado' WHERE paciente_id = $1 AND especialidad_codigo = $2 AND centro_id = $3`,
      [pacienteId, especialidadCodigo, centroId],
    );
  }

  // Cupos ------------------------------------------------------------------

  async insertarCupo(
    cupo: CupoLiberado,
    liberadoEn: string,
    db: Ejecutor,
  ): Promise<void> {
    await db.query(
      `INSERT INTO cupos_liberados (cupo_id, cita_origen_id, centro_id, especialidad_codigo, fecha_hora, duracion_min,
         profesional_id, box, liberado_en)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        cupo.cupoId,
        cupo.citaOrigenId,
        cupo.centroId,
        cupo.especialidadCodigo,
        cupo.fechaHora,
        cupo.duracionMin,
        cupo.profesionalId,
        cupo.box,
        liberadoEn,
      ],
    );
  }

  async listarCupos(
    estado: EstadoCupo | undefined,
    db: Ejecutor = this.pool,
  ): Promise<CupoGuardado[]> {
    const { rows } = await db.query<CupoGuardado>(
      `SELECT ${COLUMNAS_CUPO} FROM cupos_liberados u JOIN especialidades e ON e.codigo = u.especialidad_codigo
       WHERE ($1::text IS NULL OR u.estado = $1) ORDER BY u.fecha_hora, u.cupo_id`,
      [estado ?? null],
    );
    return rows;
  }

  async cupo(
    cupoId: string,
    db: Ejecutor = this.pool,
    bloquear = false,
  ): Promise<CupoGuardado | null> {
    const { rows } = await db.query<CupoGuardado>(
      `SELECT ${COLUMNAS_CUPO} FROM cupos_liberados u JOIN especialidades e ON e.codigo = u.especialidad_codigo
       WHERE u.cupo_id = $1 ${bloquear ? 'FOR UPDATE OF u' : ''}`,
      [cupoId],
    );
    return rows[0] ?? null;
  }

  async actualizarCupo(
    cupoId: string,
    cambios: {
      estado: EstadoCupo;
      motivoPerdida?: string | null;
      citaRecuperadaId?: string | null;
    },
    db: Ejecutor,
  ): Promise<void> {
    await db.query(
      `UPDATE cupos_liberados SET estado = $2, motivo_perdida = $3, cita_recuperada_id = COALESCE($4, cita_recuperada_id)
       WHERE cupo_id = $1`,
      [
        cupoId,
        cambios.estado,
        cambios.motivoPerdida ?? null,
        cambios.citaRecuperadaId ?? null,
      ],
    );
  }

  /** Cupos abiertos cuya hora ya llegó según el reloj simulado: pasan a perdidos. */
  async cerrarCuposVencidos(
    ahora: string,
    db: Ejecutor = this.pool,
  ): Promise<void> {
    await db.query(
      `UPDATE cupos_liberados SET estado = 'perdido', motivo_perdida = 'hora_cumplida'
       WHERE estado = 'abierto' AND fecha_hora <= $1`,
      [ahora],
    );
  }

  // Ofertas ----------------------------------------------------------------

  async ofertasDeCupos(
    cupoIds: string[],
    db: Ejecutor = this.pool,
  ): Promise<Oferta[]> {
    if (cupoIds.length === 0) return [];
    const { rows } = await db.query<Oferta>(
      `SELECT ${COLUMNAS_OFERTA} FROM ofertas o WHERE o.cupo_id = ANY($1) ORDER BY o.oferta_id`,
      [cupoIds],
    );
    return rows;
  }

  async ofertaParaActualizar(
    ofertaId: string,
    db: Ejecutor,
  ): Promise<Oferta | null> {
    const { rows } = await db.query<Oferta>(
      `SELECT ${COLUMNAS_OFERTA} FROM ofertas o WHERE o.oferta_id = $1 FOR UPDATE`,
      [ofertaId],
    );
    return rows[0] ?? null;
  }

  async insertarOferta(
    cupoId: string,
    pacienteId: string,
    ofrecidaEn: string,
    db: Ejecutor,
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO ofertas (cupo_id, paciente_id, ofrecida_en) VALUES ($1, $2, $3) RETURNING oferta_id::text AS id`,
      [cupoId, pacienteId, ofrecidaEn],
    );
    return rows[0].id;
  }

  async registrarRespuesta(
    ofertaId: string,
    respuesta: RespuestaOferta,
    respondidaEn: string,
    db: Ejecutor,
  ): Promise<void> {
    await db.query(
      'UPDATE ofertas SET respuesta = $2, respondida_en = $3 WHERE oferta_id = $1',
      [ofertaId, respuesta, respondidaEn],
    );
  }

  // Panel de la jefa -------------------------------------------------------

  async resumenPerdidas(
    db: Ejecutor = this.pool,
  ): Promise<{ cancelacionesTardias: number; noAsistio: number }> {
    const { rows } = await db.query<{ tardias: number; no_asistio: number }>(
      `SELECT
         (SELECT count(*)::int FROM eventos_cita WHERE estado_nuevo = 'cancelada' AND NOT libera_cupo) AS tardias,
         (SELECT count(*)::int FROM citas WHERE estado = 'no_asistio') AS no_asistio`,
    );
    return {
      cancelacionesTardias: rows[0].tardias,
      noAsistio: rows[0].no_asistio,
    };
  }
}
