import { Injectable, NotFoundException } from '@nestjs/common';
import { enTransaccion } from '../db/conexion.js';
import { reiniciar } from '../db/sembrar.js';
import {
  AgendaRepositorio,
  type CupoGuardado,
  type Ejecutor,
} from './agenda.repositorio.js';
import {
  aMinutos,
  cambiarEstado,
  crearOferta,
  estadoDelCupo,
  evaluarParaCupo,
  explicarOrden,
  inasistenciasRecientes,
  pacientesEnRiesgo,
  registrarRespuesta,
  ReglaNegocioError,
  transicionesDesde,
  validarBoxLibre,
  type CupoLiberado,
  type EstadoCita,
  type EstadoCupo,
  type Oferta,
  type RespuestaOferta,
} from './dominio/index.js';

/** Las citas que nacen de un cupo recuperado se registran como primera consulta (N°231: 1). */
const TIPO_CONSULTA_CUPO_RECUPERADO = 1;

/**
 * Orquesta los flujos: lee de la base, decide con el dominio y guarda.
 * Toda escritura corre en una transacción con las filas involucradas bloqueadas,
 * para que dos secretarias trabajando a la vez no ofrezcan el mismo cupo dos veces.
 */
@Injectable()
export class AgendaServicio {
  constructor(private readonly repo: AgendaRepositorio) {}

  // Reloj simulado ---------------------------------------------------------

  async reloj() {
    return this.repo.leerConfiguracion();
  }

  /** Solo se avanza: volver atrás dejaría cupos liberados "en el futuro". */
  async ajustarReloj(ahora: string) {
    aMinutos(ahora); // valida la fecha
    return enTransaccion(this.repo.pool, async (tx) => {
      const actual = await this.repo.leerConfiguracion(tx);
      if (aMinutos(ahora) < aMinutos(actual.ahora)) {
        throw new ReglaNegocioError(
          'RELOJ',
          `La hora simulada solo avanza: ya son las ${actual.ahora}. Usa "reiniciar demo" para volver al inicio.`,
        );
      }
      await this.repo.guardarAhora(ahora, tx);
      await this.repo.cerrarCuposVencidos(ahora, tx);
      return this.repo.leerConfiguracion(tx);
    });
  }

  // Agenda -----------------------------------------------------------------

  async agenda(fecha?: string) {
    const { ahora, fechaReferencia } = await this.repo.leerConfiguracion();
    const dia = fecha ?? ahora.slice(0, 10);
    const citas = await this.repo.citasDelDia(dia);
    const pacientes = [...new Set(citas.map((c) => c.pacienteId))];
    const registros = await this.repo.inasistencias(pacientes, fechaReferencia);
    const enRiesgo = pacientesEnRiesgo(registros, fechaReferencia);

    return {
      fecha: dia,
      ahora,
      dias: await this.repo.diasConCitas(),
      citas: citas.map((c) => ({
        ...c,
        riesgoInasistencia: enRiesgo.has(c.pacienteId),
        inasistenciasRecientes: enRiesgo.has(c.pacienteId)
          ? inasistenciasRecientes(c.pacienteId, registros, fechaReferencia)
              .map((r) => r.fecha)
              .sort()
          : [],
        accionesPermitidas: transicionesDesde(c.estado),
      })),
    };
  }

  /** R1 + R2: cambia el estado y, si corresponde, libera el cupo. */
  async cambiarEstadoCita(citaId: string, nuevoEstado: EstadoCita) {
    return enTransaccion(this.repo.pool, async (tx) => {
      const { ahora } = await this.repo.leerConfiguracion(tx);
      const cita = await this.repo.citaParaActualizar(citaId, tx);
      if (!cita) throw new NotFoundException(`No existe la cita ${citaId}`);

      const resultado = cambiarEstado(cita, nuevoEstado, ahora);
      await this.repo.actualizarEstadoCita(citaId, nuevoEstado, tx);
      await this.repo.registrarEvento(
        citaId,
        cita.estado,
        nuevoEstado,
        ahora,
        resultado.liberaCupo,
        tx,
      );

      let cupoId: string | null = null;
      if (resultado.liberaCupo) {
        const cupo = cupoDesdeCita(cita);
        await this.repo.insertarCupo(cupo, ahora, tx);
        cupoId = cupo.cupoId;
      }
      return {
        cita: {
          ...cita,
          estado: nuevoEstado,
          accionesPermitidas: transicionesDesde(nuevoEstado),
        },
        cupoLiberado: cupoId,
        mensaje: mensajeCambio(nuevoEstado, resultado.liberaCupo),
      };
    });
  }

  // Cupos y ofertas ---------------------------------------------------------

  async cupos(estado?: EstadoCupo) {
    const { ahora } = await this.repo.leerConfiguracion();
    await this.repo.cerrarCuposVencidos(ahora);
    const cupos = await this.repo.listarCupos(estado);
    const ofertas = await this.repo.ofertasDeCupos(cupos.map((c) => c.cupoId));
    return Promise.all(
      cupos.map((c) =>
        this.detallar(
          c,
          ofertas.filter((o) => o.cupoId === c.cupoId),
          this.repo.pool,
        ),
      ),
    );
  }

  async cupo(cupoId: string) {
    const { ahora } = await this.repo.leerConfiguracion();
    await this.repo.cerrarCuposVencidos(ahora);
    const cupo = await this.repo.cupo(cupoId);
    if (!cupo) throw new NotFoundException(`No existe el cupo ${cupoId}`);
    return this.detallar(
      cupo,
      await this.repo.ofertasDeCupos([cupoId]),
      this.repo.pool,
    );
  }

  /** R3–R5: ofrece el cupo a la siguiente persona que corresponde. El servidor elige, no la pantalla. */
  async ofrecerCupo(cupoId: string) {
    await enTransaccion(this.repo.pool, async (tx) => {
      const { ahora } = await this.repo.leerConfiguracion(tx);
      const cupo = await this.cupoAbiertoBloqueado(cupoId, ahora, tx);
      const ofertas = await this.repo.ofertasDeCupos([cupoId], tx);
      const { siguiente } = await this.evaluar(cupo, ofertas, tx);

      if (!siguiente) {
        await this.repo.actualizarCupo(
          cupoId,
          { estado: 'perdido', motivoPerdida: 'sin_candidatos' },
          tx,
        );
        throw new ReglaNegocioError(
          'R5',
          `No quedan personas en la lista a quienes ofrecer el cupo ${cupoId}.`,
        );
      }
      crearOferta('nueva', cupo, siguiente.pacienteId, ahora, ofertas); // valida R5 antes de insertar
      await this.repo.insertarOferta(cupoId, siguiente.pacienteId, ahora, tx);
    });
    return this.cupo(cupoId);
  }

  /** R5: registra la respuesta. Si acepta, crea su cita en ese horario y el cupo queda recuperado. */
  async responderOferta(ofertaId: string, respuesta: RespuestaOferta) {
    const cupoId = await enTransaccion(this.repo.pool, async (tx) => {
      const { ahora } = await this.repo.leerConfiguracion(tx);
      const oferta = await this.repo.ofertaParaActualizar(ofertaId, tx);
      if (!oferta)
        throw new NotFoundException(`No existe la oferta ${ofertaId}`);
      const cupo = await this.cupoAbiertoBloqueado(oferta.cupoId, ahora, tx);

      const respondida = registrarRespuesta(oferta, respuesta, ahora);
      await this.repo.registrarRespuesta(ofertaId, respuesta, ahora, tx);

      if (respuesta === 'acepta') {
        await this.asignarCupo(cupo, respondida, ahora, tx);
      } else {
        const ofertas = await this.repo.ofertasDeCupos([cupo.cupoId], tx);
        const { siguiente } = await this.evaluar(cupo, ofertas, tx);
        if (estadoDelCupo(ofertas, siguiente !== null, false) === 'perdido') {
          await this.repo.actualizarCupo(
            cupo.cupoId,
            { estado: 'perdido', motivoPerdida: 'sin_candidatos' },
            tx,
          );
        }
      }
      return cupo.cupoId;
    });
    return this.cupo(cupoId);
  }

  // Panel de la jefa --------------------------------------------------------

  async panel() {
    const cupos = await this.cupos();
    const contar = (e: EstadoCupo) =>
      cupos.filter((c) => c.estado === e).length;
    const ofertas = cupos.flatMap((c) =>
      c.ofertas.map((o) => ({
        ...o,
        especialidadNombre: c.especialidadNombre,
        cupoFechaHora: c.fechaHora,
      })),
    );
    const recuperados = contar('recuperado');
    const cerrados = recuperados + contar('perdido');

    return {
      ahora: (await this.repo.leerConfiguracion()).ahora,
      cupos: {
        liberados: cupos.length,
        recuperados,
        perdidos: contar('perdido'),
        abiertos: contar('abierto'),
        tasaRecuperacion: cerrados
          ? Math.round((recuperados / cerrados) * 100)
          : null,
      },
      motivosPerdida: {
        sinCandidatos: cupos.filter((c) => c.motivoPerdida === 'sin_candidatos')
          .length,
        horaCumplida: cupos.filter((c) => c.motivoPerdida === 'hora_cumplida')
          .length,
        ...(await this.repo.resumenPerdidas()),
      },
      ofertas: {
        total: ofertas.length,
        aceptadas: ofertas.filter((o) => o.respuesta === 'acepta').length,
        rechazadas: ofertas.filter((o) => o.respuesta === 'rechaza').length,
        sinRespuesta: ofertas.filter((o) => o.respuesta === 'no_contesta')
          .length,
        pendientes: ofertas.filter((o) => o.respuesta === null).length,
      },
      historialOfertas: ofertas.sort(
        (a, b) =>
          aMinutos(b.ofrecidaEn) - aMinutos(a.ofrecidaEn) ||
          Number(b.ofertaId) - Number(a.ofertaId),
      ),
      porEspecialidad: resumirPorEspecialidad(cupos),
    };
  }

  async reiniciarDemo() {
    await reiniciar(this.repo.pool);
    return this.repo.leerConfiguracion();
  }

  // Auxiliares --------------------------------------------------------------

  private async cupoAbiertoBloqueado(
    cupoId: string,
    ahora: string,
    tx: Ejecutor,
  ): Promise<CupoGuardado> {
    await this.repo.cerrarCuposVencidos(ahora, tx);
    const cupo = await this.repo.cupo(cupoId, tx, true);
    if (!cupo) throw new NotFoundException(`No existe el cupo ${cupoId}`);
    if (cupo.estado !== 'abierto') {
      throw new ReglaNegocioError(
        'R5',
        `El cupo ${cupoId} ya está ${cupo.estado}${cupo.motivoPerdida === 'hora_cumplida' ? ' (llegó su hora)' : ''}.`,
      );
    }
    return cupo;
  }

  /** Evalúa la lista de espera para un cupo con las reglas del dominio. */
  private async evaluar(cupo: CupoLiberado, ofertas: Oferta[], db: Ejecutor) {
    const lista = await this.repo.listaEsperaDeEspecialidad(
      cupo.especialidadCodigo,
      db,
    );
    const citas = await this.repo.citasQueSeCruzan(
      lista.map((e) => e.pacienteId),
      cupo.fechaHora,
      cupo.duracionMin,
      db,
    );
    const evaluacion = evaluarParaCupo(cupo, lista, citas, ofertas);
    return {
      evaluacion,
      siguiente: evaluacion.find((e) => e.elegible)?.entrada ?? null,
    };
  }

  private async asignarCupo(
    cupo: CupoGuardado,
    oferta: Oferta,
    ahora: string,
    tx: Ejecutor,
  ): Promise<void> {
    const nueva = {
      citaId: `CIT-R${cupo.citaOrigenId.replace('CIT-', '')}`,
      fechaHora: cupo.fechaHora,
      duracionMin: cupo.duracionMin,
      profesionalId: cupo.profesionalId,
      box: cupo.box,
      centroId: cupo.centroId,
      especialidadCodigo: cupo.especialidadCodigo,
      pacienteId: oferta.pacienteId,
      estado: 'agendada' as const,
      tipoConsultaCodigo: TIPO_CONSULTA_CUPO_RECUPERADO,
      cupoOrigenId: cupo.cupoId,
    };
    validarBoxLibre(
      nueva,
      await this.repo.citasDelDia(cupo.fechaHora.slice(0, 10), tx),
    ); // R6 (la base también lo protege)
    await this.repo.insertarCita(nueva, tx);
    await this.repo.registrarEvento(
      nueva.citaId,
      null,
      'agendada',
      ahora,
      false,
      tx,
    );
    await this.repo.marcarAsignado(
      oferta.pacienteId,
      cupo.especialidadCodigo,
      cupo.centroId,
      tx,
    );
    await this.repo.actualizarCupo(
      cupo.cupoId,
      { estado: 'recuperado', citaRecuperadaId: nueva.citaId },
      tx,
    );
  }

  /** Lo que la secretaria necesita ver de un cupo: a quién ofrecer, por qué y el historial. */
  private async detallar(cupo: CupoGuardado, ofertas: Oferta[], db: Ejecutor) {
    const pendiente = ofertas.find((o) => o.respuesta === null) ?? null;
    let siguiente = null;
    let descartados: { pacienteId: string; motivo: string }[] = [];
    let enEspera = 0;

    if (cupo.estado === 'abierto') {
      const { evaluacion, siguiente: s } = await this.evaluar(
        cupo,
        ofertas,
        db,
      );
      siguiente = s && !pendiente ? { ...s, motivo: explicarOrden(s) } : null;
      enEspera = evaluacion.filter((e) => e.elegible).length;
      descartados = evaluacion
        .filter((e) => e.motivo && e.motivo !== 'ya_ofrecido')
        .map((e) => ({
          pacienteId: e.entrada.pacienteId,
          prioridad: e.entrada.prioridad,
          motivo: TEXTO_DESCARTE[e.motivo!],
        }));
    }

    return {
      ...cupo,
      ofertaPendiente: pendiente,
      siguienteCandidato: siguiente,
      candidatosRestantes: enEspera,
      descartados,
      ofertas,
    };
  }
}

const TEXTO_DESCARTE: Record<string, string> = {
  otro_centro: 'Espera en otro centro',
  cita_a_esa_hora: 'Ya tiene otra cita a esa hora',
  otra_especialidad: 'Espera otra especialidad',
};

function cupoDesdeCita(cita: {
  citaId: string;
  centroId: string;
  especialidadCodigo: number;
  fechaHora: string;
  duracionMin: number;
  profesionalId: string;
  box: string;
}): CupoLiberado {
  return {
    cupoId: `CUP-${cita.citaId.replace('CIT-', '')}`,
    citaOrigenId: cita.citaId,
    centroId: cita.centroId,
    especialidadCodigo: cita.especialidadCodigo,
    fechaHora: cita.fechaHora,
    duracionMin: cita.duracionMin,
    profesionalId: cita.profesionalId,
    box: cita.box,
  };
}

function mensajeCambio(estado: EstadoCita, liberaCupo: boolean): string {
  if (estado === 'cancelada') {
    return liberaCupo
      ? 'Cita cancelada. Se liberó un cupo para ofrecer a la lista de espera.'
      : 'Cita cancelada con menos de 60 minutos de anticipación: el cupo no se ofrece.';
  }
  if (estado === 'no_asistio')
    return 'Inasistencia registrada. El cupo no se libera porque la hora ya pasó.';
  return 'Estado actualizado.';
}

function resumirPorEspecialidad(
  cupos: { especialidadNombre: string; estado: EstadoCupo }[],
) {
  const mapa = new Map<
    string,
    {
      especialidad: string;
      liberados: number;
      recuperados: number;
      perdidos: number;
    }
  >();
  for (const c of cupos) {
    const fila = mapa.get(c.especialidadNombre) ?? {
      especialidad: c.especialidadNombre,
      liberados: 0,
      recuperados: 0,
      perdidos: 0,
    };
    fila.liberados++;
    if (c.estado === 'recuperado') fila.recuperados++;
    if (c.estado === 'perdido') fila.perdidos++;
    mapa.set(c.especialidadNombre, fila);
  }
  return [...mapa.values()];
}
