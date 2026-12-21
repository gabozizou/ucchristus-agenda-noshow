import {
  cambiarEstado,
  liberaCupo,
  transicionPermitida,
} from './estados-cita.js';
import { ReglaNegocioError } from './errores.js';
import type { Cita, EstadoCita } from './tipos.js';

const cita = (estado: EstadoCita, fechaHora = '2026-12-17 10:00'): Cita => ({
  citaId: 'CIT-T1',
  fechaHora,
  duracionMin: 30,
  profesionalId: 'PROF-01',
  box: 'B1',
  centroId: 'CEN-01',
  especialidadCodigo: 3,
  pacienteId: 'PAC-001',
  estado,
});

describe('R1 · transiciones de estado', () => {
  const permitidas: [EstadoCita, EstadoCita][] = [
    ['agendada', 'confirmada'],
    ['confirmada', 'llego'],
    ['llego', 'atendida'],
    ['agendada', 'cancelada'],
    ['agendada', 'no_asistio'],
    ['confirmada', 'cancelada'],
    ['confirmada', 'no_asistio'],
  ];
  it.each(permitidas)('permite %s → %s', (desde, hacia) => {
    expect(transicionPermitida(desde, hacia)).toBe(true);
  });

  const rechazadas: [EstadoCita, EstadoCita][] = [
    ['agendada', 'llego'], // salta la confirmación
    ['agendada', 'atendida'],
    ['confirmada', 'atendida'],
    ['llego', 'cancelada'],
    ['llego', 'no_asistio'],
    ['atendida', 'no_asistio'], // CA4
    ['cancelada', 'confirmada'],
    ['no_asistio', 'llego'],
    ['confirmada', 'agendada'], // no se retrocede
    ['agendada', 'agendada'],
  ];
  it.each(rechazadas)('rechaza %s → %s', (desde, hacia) => {
    expect(transicionPermitida(desde, hacia)).toBe(false);
    expect(() => cambiarEstado(cita(desde), hacia, '2026-12-16 12:00')).toThrow(
      ReglaNegocioError,
    );
  });

  it('no modifica la cita original (inmutable)', () => {
    const original = cita('agendada');
    const { cita: nueva } = cambiarEstado(
      original,
      'confirmada',
      '2026-12-16 12:00',
    );
    expect(original.estado).toBe('agendada');
    expect(nueva.estado).toBe('confirmada');
  });
});

describe('R2 · liberación de cupo', () => {
  it('libera si se cancela con más de 60 minutos', () => {
    expect(
      liberaCupo(cita('confirmada'), 'cancelada', '2026-12-17 08:00'),
    ).toBe(true);
  });
  it('libera con 60 minutos exactos (borde)', () => {
    expect(
      liberaCupo(cita('confirmada'), 'cancelada', '2026-12-17 09:00'),
    ).toBe(true);
  });
  it('no libera con 59 minutos', () => {
    expect(
      liberaCupo(cita('confirmada'), 'cancelada', '2026-12-17 09:01'),
    ).toBe(false);
  });
  it('no libera un no_asistio aunque falte mucho', () => {
    expect(
      liberaCupo(cita('confirmada'), 'no_asistio', '2026-12-16 08:00'),
    ).toBe(false);
  });
  it('cuenta los minutos a través del cambio de día', () => {
    expect(
      liberaCupo(
        cita('agendada', '2026-12-17 00:30'),
        'cancelada',
        '2026-12-16 23:30',
      ),
    ).toBe(true);
  });
});
