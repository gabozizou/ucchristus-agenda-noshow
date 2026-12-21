import { validarBoxLibre } from './box.js';
import { ReglaNegocioError } from './errores.js';
import { crearOferta, estadoDelCupo, registrarRespuesta } from './ofertas.js';
import { tieneRiesgoInasistencia } from './riesgo.js';
import type {
  Cita,
  CupoLiberado,
  Oferta,
  RegistroAsistencia,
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

describe('R5 · registro de ofertas', () => {
  it('crea una oferta pendiente con quién y cuándo', () => {
    const o = crearOferta('OF-1', cupo, 'PAC-022', '2026-12-16 12:00', []);
    expect(o).toMatchObject({
      pacienteId: 'PAC-022',
      ofrecidaEn: '2026-12-16 12:00',
      respuesta: null,
    });
  });

  it('no permite dos ofertas pendientes para el mismo cupo', () => {
    const pendiente = crearOferta(
      'OF-1',
      cupo,
      'PAC-022',
      '2026-12-16 12:00',
      [],
    );
    expect(() =>
      crearOferta('OF-2', cupo, 'PAC-014', '2026-12-16 12:01', [pendiente]),
    ).toThrow(ReglaNegocioError);
  });

  it('no permite ofrecer un cupo ya aceptado', () => {
    const aceptada = registrarRespuesta(
      crearOferta('OF-1', cupo, 'PAC-022', '2026-12-16 12:00', []),
      'acepta',
      '2026-12-16 12:05',
    );
    expect(() =>
      crearOferta('OF-2', cupo, 'PAC-014', '2026-12-16 12:06', [aceptada]),
    ).toThrow(ReglaNegocioError);
  });

  it('la respuesta se registra una sola vez', () => {
    const respondida = registrarRespuesta(
      crearOferta('OF-1', cupo, 'PAC-022', '2026-12-16 12:00', []),
      'rechaza',
      '2026-12-16 12:05',
    );
    expect(respondida).toMatchObject({
      respuesta: 'rechaza',
      respondidaEn: '2026-12-16 12:05',
    });
    expect(() =>
      registrarRespuesta(respondida, 'acepta', '2026-12-16 12:10'),
    ).toThrow(ReglaNegocioError);
  });

  it('calcula el estado del cupo', () => {
    const rechazo: Oferta = {
      ofertaId: 'OF-1',
      cupoId: 'CUP-1',
      pacienteId: 'PAC-1',
      ofrecidaEn: 'x',
      respuesta: 'rechaza',
      respondidaEn: 'x',
    };
    const acepto: Oferta = {
      ...rechazo,
      ofertaId: 'OF-2',
      respuesta: 'acepta',
    };
    expect(estadoDelCupo([rechazo, acepto], false, false)).toBe('recuperado');
    expect(estadoDelCupo([rechazo], true, false)).toBe('abierto');
    expect(estadoDelCupo([rechazo], false, false)).toBe('perdido');
    expect(estadoDelCupo([rechazo], true, true)).toBe('perdido');
  });
});

describe('R6 · un box, una cita a la vez', () => {
  const base: Cita = {
    citaId: 'CIT-1',
    fechaHora: '2026-12-17 10:00',
    duracionMin: 30,
    profesionalId: 'PROF-01',
    box: 'B1',
    centroId: 'CEN-01',
    especialidadCodigo: 3,
    pacienteId: 'PAC-1',
    estado: 'confirmada',
  };

  it('rechaza otra cita en el mismo box y horario', () => {
    expect(() =>
      validarBoxLibre({ ...base, citaId: 'CIT-2', pacienteId: 'PAC-2' }, [
        base,
      ]),
    ).toThrow(ReglaNegocioError);
  });
  it('rechaza un cruce parcial', () => {
    expect(() =>
      validarBoxLibre(
        { ...base, citaId: 'CIT-2', fechaHora: '2026-12-17 10:15' },
        [base],
      ),
    ).toThrow(ReglaNegocioError);
  });
  it('permite usar el box de una cita cancelada (el cupo recuperado)', () => {
    expect(() =>
      validarBoxLibre({ ...base, citaId: 'CIT-2' }, [
        { ...base, estado: 'cancelada' },
      ]),
    ).not.toThrow();
  });
  it('permite otro box a la misma hora, o el mismo box a las 10:30', () => {
    expect(() =>
      validarBoxLibre({ ...base, citaId: 'CIT-2', box: 'B2' }, [base]),
    ).not.toThrow();
    expect(() =>
      validarBoxLibre(
        { ...base, citaId: 'CIT-2', fechaHora: '2026-12-17 10:30' },
        [base],
      ),
    ).not.toThrow();
  });
});

describe('R7 · riesgo de inasistencia', () => {
  const r = (
    fecha: string,
    estadoFinal: RegistroAsistencia['estadoFinal'] = 'no_asistio',
  ): RegistroAsistencia => ({ pacienteId: 'PAC-1', fecha, estadoFinal });
  const ref = '2026-12-16';

  it('2 inasistencias dentro de 90 días: en riesgo', () => {
    expect(
      tieneRiesgoInasistencia('PAC-1', [r('2026-11-01'), r('2026-12-01')], ref),
    ).toBe(true);
  });
  it('1 inasistencia: sin riesgo', () => {
    expect(tieneRiesgoInasistencia('PAC-1', [r('2026-12-01')], ref)).toBe(
      false,
    );
  });
  it('el día 90 exacto (17-09) cuenta; el 91 (16-09) no', () => {
    expect(
      tieneRiesgoInasistencia('PAC-1', [r('2026-09-17'), r('2026-12-01')], ref),
    ).toBe(true);
    expect(
      tieneRiesgoInasistencia('PAC-1', [r('2026-09-16'), r('2026-12-01')], ref),
    ).toBe(false);
  });
  it('cancelaciones y asistencias no cuentan', () => {
    expect(
      tieneRiesgoInasistencia(
        'PAC-1',
        [
          r('2026-11-01', 'cancelada'),
          r('2026-12-01'),
          r('2026-12-02', 'asistio'),
        ],
        ref,
      ),
    ).toBe(false);
  });
  it('inasistencias posteriores a la fecha de referencia no cuentan', () => {
    expect(
      tieneRiesgoInasistencia('PAC-1', [r('2026-12-01'), r('2026-12-20')], ref),
    ).toBe(false);
  });
});
