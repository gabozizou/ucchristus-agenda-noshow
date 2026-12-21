import {
  nivelSegunInasistencias,
  priorizarRecordatorios,
} from './recordatorios.js';
import type { Cita, EstadoCita, RegistroAsistencia } from './tipos.js';

const cita = (
  citaId: string,
  pacienteId: string,
  fechaHora: string,
  estado: EstadoCita = 'agendada',
): Cita => ({
  citaId,
  fechaHora,
  duracionMin: 30,
  profesionalId: 'PROF-01',
  box: 'B1',
  centroId: 'CEN-01',
  especialidadCodigo: 3,
  pacienteId,
  estado,
});
const falta = (pacienteId: string, fecha: string): RegistroAsistencia => ({
  pacienteId,
  fecha,
  estadoFinal: 'no_asistio',
});

const REF = '2026-12-16';
const AHORA = '2026-12-16 12:00';

describe('Recordatorios priorizados por riesgo', () => {
  it('clasifica el nivel por inasistencias recientes', () => {
    expect(nivelSegunInasistencias(0)).toBe('bajo');
    expect(nivelSegunInasistencias(1)).toBe('medio');
    expect(nivelSegunInasistencias(2)).toBe('alto');
    expect(nivelSegunInasistencias(4)).toBe('alto');
  });

  it('ordena por nivel, luego por más inasistencias y luego por la cita más próxima', () => {
    const citas = [
      cita('C1', 'PAC-SIN', '2026-12-16 14:00'),
      cita('C2', 'PAC-UNA', '2026-12-17 09:00'),
      cita('C3', 'PAC-DOS', '2026-12-17 11:00'),
      cita('C4', 'PAC-TRES', '2026-12-17 15:00'),
      cita('C5', 'PAC-DOS-B', '2026-12-16 16:00'),
    ];
    const registros = [
      falta('PAC-UNA', '2026-11-01'),
      falta('PAC-DOS', '2026-10-01'),
      falta('PAC-DOS', '2026-11-01'),
      falta('PAC-DOS-B', '2026-10-02'),
      falta('PAC-DOS-B', '2026-11-02'),
      falta('PAC-TRES', '2026-10-01'),
      falta('PAC-TRES', '2026-11-01'),
      falta('PAC-TRES', '2026-12-01'),
    ];
    const orden = priorizarRecordatorios(citas, registros, REF, AHORA).map(
      (r) => `${r.cita.pacienteId}:${r.nivel}`,
    );
    expect(orden).toEqual([
      'PAC-TRES:alto',
      'PAC-DOS-B:alto',
      'PAC-DOS:alto',
      'PAC-UNA:medio',
      'PAC-SIN:bajo',
    ]);
  });

  it('solo incluye citas agendadas o confirmadas que aún no pasan', () => {
    const citas = [
      cita('C1', 'PAC-1', '2026-12-16 11:00'), // ya pasó
      cita('C2', 'PAC-2', '2026-12-16 12:00'), // es ahora: ya no tiene sentido recordar
      cita('C3', 'PAC-3', '2026-12-16 12:30', 'confirmada'),
      cita('C4', 'PAC-4', '2026-12-16 13:00', 'cancelada'),
      cita('C5', 'PAC-5', '2026-12-16 13:00', 'llego'),
    ];
    expect(
      priorizarRecordatorios(citas, [], REF, AHORA).map((r) => r.cita.citaId),
    ).toEqual(['C3']);
  });

  it('usa la misma ventana de 90 días que R7', () => {
    const r = priorizarRecordatorios(
      [cita('C1', 'PAC-1', '2026-12-17 09:00')],
      [falta('PAC-1', '2026-09-16'), falta('PAC-1', '2026-12-01')], // el 16-09 está fuera (día 91)
      REF,
      AHORA,
    );
    expect(r[0]).toMatchObject({
      nivel: 'medio',
      inasistencias: ['2026-12-01'],
    });
  });
});
