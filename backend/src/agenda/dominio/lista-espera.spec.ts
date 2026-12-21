import {
  candidatosParaCupo,
  evaluarParaCupo,
  explicarOrden,
  ordenarListaEspera,
} from './lista-espera.js';
import type {
  Cita,
  CupoLiberado,
  EntradaListaEspera,
  Oferta,
} from './tipos.js';

const cupo: CupoLiberado = {
  cupoId: 'CUP-1',
  citaOrigenId: 'CIT-X',
  centroId: 'CEN-01',
  especialidadCodigo: 3,
  fechaHora: '2026-12-17 10:00',
  duracionMin: 30,
  profesionalId: 'PROF-01',
  box: 'B1',
};

const espera = (
  pacienteId: string,
  prioridad: EntradaListaEspera['prioridad'],
  fechaIngreso: string,
  extra: Partial<EntradaListaEspera> = {},
): EntradaListaEspera => ({
  pacienteId,
  especialidadCodigo: 3,
  prioridad,
  fechaIngreso,
  centroId: 'CEN-01',
  ...extra,
});

const citaDe = (
  pacienteId: string,
  fechaHora: string,
  estado: Cita['estado'] = 'confirmada',
): Cita => ({
  citaId: `CIT-${pacienteId}`,
  fechaHora,
  duracionMin: 30,
  profesionalId: 'PROF-09',
  box: 'B9',
  centroId: 'CEN-01',
  especialidadCodigo: 53,
  pacienteId,
  estado,
});

const oferta = (
  pacienteId: string,
  respuesta: Oferta['respuesta'],
): Oferta => ({
  ofertaId: `OF-${pacienteId}`,
  cupoId: cupo.cupoId,
  pacienteId,
  ofrecidaEn: '2026-12-16 12:00',
  respuesta,
  respondidaEn: respuesta ? '2026-12-16 12:05' : null,
});

describe('R3 · orden de la lista de espera', () => {
  it('ordena por prioridad y luego por ingreso más antiguo', () => {
    const orden = ordenarListaEspera([
      espera('PAC-B', 'Baja', '2026-01-01'),
      espera('PAC-M', 'Media', '2026-05-01'),
      espera('PAC-A2', 'Alta', '2026-11-30'),
      espera('PAC-A1', 'Alta', '2026-11-01'),
    ]).map((e) => e.pacienteId);
    expect(orden).toEqual(['PAC-A1', 'PAC-A2', 'PAC-M', 'PAC-B']);
  });

  it('una Baja muy antigua no supera a una Alta reciente', () => {
    const [primero] = ordenarListaEspera([
      espera('PAC-B', 'Baja', '2025-01-01'),
      espera('PAC-A', 'Alta', '2026-12-15'),
    ]);
    expect(primero.pacienteId).toBe('PAC-A');
  });

  it('desempata por paciente_id para ser determinista', () => {
    const orden = ordenarListaEspera([
      espera('PAC-2', 'Alta', '2026-11-01'),
      espera('PAC-1', 'Alta', '2026-11-01'),
    ]);
    expect(orden.map((e) => e.pacienteId)).toEqual(['PAC-1', 'PAC-2']);
  });

  it('explica el motivo del orden', () => {
    expect(explicarOrden(espera('PAC-1', 'Alta', '2026-11-28'))).toBe(
      'Prioridad Alta, en espera desde el 28-11-2026',
    );
  });
});

describe('R4 · a quién se puede ofrecer', () => {
  it('excluye otra especialidad y otro centro', () => {
    const lista = [
      espera('PAC-OK', 'Media', '2026-11-01'),
      espera('PAC-DERMA', 'Alta', '2026-10-01', { especialidadCodigo: 12 }),
      espera('PAC-NUNOA', 'Alta', '2026-10-01', { centroId: 'CEN-02' }),
    ];
    expect(
      candidatosParaCupo(cupo, lista, [], []).map((e) => e.pacienteId),
    ).toEqual(['PAC-OK']);
    const evaluacion = evaluarParaCupo(cupo, lista, [], []);
    expect(
      evaluacion.find((e) => e.entrada.pacienteId === 'PAC-NUNOA')?.motivo,
    ).toBe('otro_centro');
  });

  it('excluye a quien tiene otra cita a esa hora, de cualquier especialidad', () => {
    const lista = [
      espera('PAC-OCUPADO', 'Alta', '2026-10-01'),
      espera('PAC-LIBRE', 'Baja', '2026-11-01'),
    ];
    const citas = [citaDe('PAC-OCUPADO', '2026-12-17 10:00')];
    expect(
      candidatosParaCupo(cupo, lista, citas, []).map((e) => e.pacienteId),
    ).toEqual(['PAC-LIBRE']);
  });

  it('también excluye si la otra cita se cruza parcialmente (09:45 de 30 min)', () => {
    const citas = [citaDe('PAC-1', '2026-12-17 09:45')];
    expect(
      candidatosParaCupo(
        cupo,
        [espera('PAC-1', 'Alta', '2026-10-01')],
        citas,
        [],
      ),
    ).toEqual([]);
  });

  it('una cita contigua (10:30) no impide la oferta', () => {
    const citas = [citaDe('PAC-1', '2026-12-17 10:30')];
    expect(
      candidatosParaCupo(
        cupo,
        [espera('PAC-1', 'Alta', '2026-10-01')],
        citas,
        [],
      ),
    ).toHaveLength(1);
  });

  it('una cita cancelada a esa hora no impide la oferta', () => {
    const citas = [citaDe('PAC-1', '2026-12-17 10:00', 'cancelada')];
    expect(
      candidatosParaCupo(
        cupo,
        [espera('PAC-1', 'Alta', '2026-10-01')],
        citas,
        [],
      ),
    ).toHaveLength(1);
  });
});

describe('R5 · pasar a la siguiente persona', () => {
  it('salta a quien ya rechazó o no contestó este cupo', () => {
    const lista = [
      espera('PAC-1', 'Alta', '2026-10-01'),
      espera('PAC-2', 'Alta', '2026-10-02'),
      espera('PAC-3', 'Alta', '2026-10-03'),
    ];
    const ofertas = [
      oferta('PAC-1', 'rechaza'),
      oferta('PAC-2', 'no_contesta'),
    ];
    expect(
      candidatosParaCupo(cupo, lista, [], ofertas).map((e) => e.pacienteId),
    ).toEqual(['PAC-3']);
  });
});
