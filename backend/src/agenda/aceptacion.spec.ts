/**
 * Criterios de aceptación CA1–CA5 y los dos ejemplos adicionales,
 * leídos directamente de datos/ejemplos_aceptacion.json y de los CSV del paquete.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cargarPaquete, carpetaDatos } from './datos/cargar-paquete.js';
import {
  cambiarEstado,
  candidatosParaCupo,
  crearOferta,
  registrarRespuesta,
  ReglaNegocioError,
  siguienteCandidato,
  tieneRiesgoInasistencia,
  type Cita,
  type CupoLiberado,
  type EntradaListaEspera,
  type Oferta,
} from './dominio/index.js';

const ejemplos = JSON.parse(
  readFileSync(join(carpetaDatos(), 'ejemplos_aceptacion.json'), 'utf8'),
);
const paquete = cargarPaquete();
const CARDIOLOGIA = 3;

function cupoDesdeCita(cita: Cita): CupoLiberado {
  return {
    cupoId: `CUP-${cita.citaId}`,
    citaOrigenId: cita.citaId,
    centroId: cita.centroId,
    especialidadCodigo: cita.especialidadCodigo,
    fechaHora: cita.fechaHora,
    duracionMin: cita.duracionMin,
    profesionalId: cita.profesionalId,
    box: cita.box,
  };
}

/** Cancela una cita del paquete en la hora indicada y devuelve el cupo, si se libera. */
function cancelar(citaId: string, ahora: string): CupoLiberado | null {
  const cita = paquete.citas.find((c) => c.citaId === citaId)!;
  const { liberaCupo } = cambiarEstado(cita, 'cancelada', ahora);
  return liberaCupo ? cupoDesdeCita(cita) : null;
}

const cupoCA1: CupoLiberado = {
  cupoId: 'CUP-CA1',
  citaOrigenId: 'CIT-CA1',
  centroId: ejemplos.CA1.cupo.centro_id,
  especialidadCodigo: CARDIOLOGIA,
  fechaHora: ejemplos.CA1.cupo.inicio,
  duracionMin: 30,
  profesionalId: 'PROF-01',
  box: 'B1',
};
const listaCA1: EntradaListaEspera[] = ejemplos.CA1.lista_espera.map(
  (e: {
    paciente_id: string;
    prioridad: EntradaListaEspera['prioridad'];
    fecha_ingreso: string;
  }) => ({
    pacienteId: e.paciente_id,
    prioridad: e.prioridad,
    fechaIngreso: e.fecha_ingreso,
    especialidadCodigo: CARDIOLOGIA,
    centroId: 'CEN-01',
  }),
);

describe('Criterios de aceptación', () => {
  it('CA1: el cupo de Cardiología se ofrece primero a PAC-022', () => {
    const orden = candidatosParaCupo(cupoCA1, listaCA1, [], []).map(
      (e) => e.pacienteId,
    );
    expect(orden).toEqual(ejemplos.CA1.esperado_orden);
  });

  it('CA2: si PAC-022 rechaza, el cupo pasa a PAC-014 y quedan dos ofertas registradas', () => {
    const ofertas: Oferta[] = [];
    const primero = siguienteCandidato(cupoCA1, listaCA1, [], ofertas)!;
    expect(primero.pacienteId).toBe(ejemplos.CA2.ofertas[0].paciente_id);

    const oferta1 = crearOferta(
      'OF-1',
      cupoCA1,
      primero.pacienteId,
      '2026-12-16 12:00',
      ofertas,
    );
    ofertas.push(registrarRespuesta(oferta1, 'rechaza', '2026-12-16 12:05'));

    const segundo = siguienteCandidato(cupoCA1, listaCA1, [], ofertas)!;
    expect(segundo.pacienteId).toBe(ejemplos.CA2.esperado_siguiente);
    ofertas.push(
      crearOferta(
        'OF-2',
        cupoCA1,
        segundo.pacienteId,
        '2026-12-16 12:06',
        ofertas,
      ),
    );

    expect(ofertas).toHaveLength(ejemplos.CA2.esperado_ofertas_registradas);
    expect(ofertas.map((o) => [o.pacienteId, o.respuesta])).toEqual([
      ['PAC-022', 'rechaza'],
      ['PAC-014', null],
    ]);
  });

  it('CA3: una cita cancelada 30 minutos antes no libera el cupo', () => {
    const cita: Cita = {
      ...paquete.citas[0],
      fechaHora: ejemplos.CA3.cita_inicio,
      estado: 'confirmada',
    };
    const { liberaCupo } = cambiarEstado(
      cita,
      'cancelada',
      ejemplos.CA3.cancelada_en,
    );
    expect(liberaCupo).toBe(ejemplos.CA3.esperado_cupo_liberado);
  });

  it('CA4: una cita atendida no se puede marcar como no_asistio', () => {
    const cita: Cita = {
      ...paquete.citas[0],
      estado: ejemplos.CA4.estado_actual,
    };
    expect(() =>
      cambiarEstado(cita, ejemplos.CA4.intento, '2026-12-16 12:00'),
    ).toThrow(ReglaNegocioError);
  });

  it('CA5: PAC-052 aparece con riesgo de inasistencia en la agenda del 16-12', () => {
    const { paciente_id, fecha_referencia, inasistencias_en_historial } =
      ejemplos.CA5;
    const inasistencias = paquete.historial
      .filter(
        (r) => r.pacienteId === paciente_id && r.estadoFinal === 'no_asistio',
      )
      .map((r) => r.fecha);
    expect(inasistencias).toEqual(inasistencias_en_historial);
    expect(
      tieneRiesgoInasistencia(paciente_id, paquete.historial, fecha_referencia),
    ).toBe(true);
    expect(
      paquete.citas.some(
        (c) =>
          c.pacienteId === paciente_id && c.fechaHora.startsWith('2026-12-16'),
      ),
    ).toBe(true);
  });
});

describe('Ejemplos adicionales con los archivos reales', () => {
  it('Cardiología CIT-0068: PAC-022, luego PAC-014; PAC-070 (CEN-02) no corresponde', () => {
    const ej = ejemplos.ejemplos_adicionales_con_los_archivos.cupo_cardiologia;
    const cupo = cancelar(ej.cita_id, ej.si_se_cancela_antes_de)!;
    expect(cupo).not.toBeNull();
    const orden = candidatosParaCupo(
      cupo,
      paquete.listaEspera,
      paquete.citas,
      [],
    ).map((e) => e.pacienteId);
    expect(orden.slice(0, 2)).toEqual([
      ej.esperado_primero,
      ej.esperado_segundo,
    ]);
    expect(orden).not.toContain('PAC-070');
  });

  it('Dermatología CIT-0088: PAC-060 tiene cita a esa hora y se salta; va PAC-061', () => {
    const ej = ejemplos.ejemplos_adicionales_con_los_archivos.cupo_dermatologia;
    const cupo = cancelar(ej.cita_id, ej.si_se_cancela_antes_de)!;
    const orden = candidatosParaCupo(
      cupo,
      paquete.listaEspera,
      paquete.citas,
      [],
    ).map((e) => e.pacienteId);
    expect(orden[0]).toBe(ej.esperado_primero);
    expect(orden).not.toContain('PAC-060');
  });
});

describe('Calidad de los datos del paquete', () => {
  it('ningún box tiene dos citas activas que se crucen (R6)', async () => {
    const { validarBoxLibre } = await import('./dominio/index.js');
    for (const c of paquete.citas.filter((x) => x.estado !== 'cancelada')) {
      expect(() => validarBoxLibre(c, paquete.citas)).not.toThrow();
    }
  });

  it('todas las especialidades usan un código de la Norma Técnica N°231', () => {
    const codigos = new Set(paquete.especialidades.map((e) => e.codigo));
    for (const c of paquete.citas)
      expect(codigos.has(c.especialidadCodigo)).toBe(true);
    for (const e of paquete.listaEspera)
      expect(codigos.has(e.especialidadCodigo)).toBe(true);
  });
});
