import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse } from 'csv-parse/sync';
import type { Cita, EntradaListaEspera, EstadoCita, Prioridad, RegistroAsistencia } from '../dominio/index.js';

/** Carpeta con los archivos del paquete. Por defecto, ../datos desde backend/. */
export function carpetaDatos(): string {
  return resolve(process.env.DATOS_DIR ?? join(process.cwd(), '..', 'datos'));
}

/**
 * La agenda no trae centro: según el LEEME, todas sus citas son de CEN-01.
 * Queda como decisión documentada en el README.
 */
export const CENTRO_DE_LA_AGENDA = 'CEN-01';

type Fila = Record<string, string>;

function leerCsv(carpeta: string, archivo: string): Fila[] {
  return parse(readFileSync(join(carpeta, archivo), 'utf8'), {
    columns: true,
    bom: true,
    skip_empty_lines: true,
    trim: true,
  }) as Fila[];
}

export interface Centro {
  centroId: string;
  nombre: string;
  codigoDeis: string;
  regionCodigo: number;
  comunaCodigo: number;
}

export interface CodigoN231 {
  codigo: number;
  valor: string;
}

export interface PaqueteDatos {
  citas: Cita[];
  listaEspera: EntradaListaEspera[];
  historial: RegistroAsistencia[];
  centros: Centro[];
  especialidades: CodigoN231[];
}

export function cargarPaquete(carpeta = carpetaDatos()): PaqueteDatos {
  const citas: Cita[] = leerCsv(carpeta, 'agenda.csv').map((f) => ({
    citaId: f.cita_id,
    fechaHora: f.fecha_hora,
    duracionMin: Number(f.duracion_min),
    profesionalId: f.profesional_id,
    box: f.box,
    centroId: CENTRO_DE_LA_AGENDA,
    especialidadCodigo: Number(f.especialidad_codigo),
    pacienteId: f.paciente_id,
    estado: f.estado as EstadoCita,
  }));

  const listaEspera: EntradaListaEspera[] = leerCsv(carpeta, 'lista_espera.csv').map((f) => ({
    pacienteId: f.paciente_id,
    especialidadCodigo: Number(f.especialidad_codigo),
    prioridad: f.prioridad as Prioridad,
    fechaIngreso: f.fecha_ingreso,
    centroId: f.centro_id,
  }));

  const historial: RegistroAsistencia[] = leerCsv(carpeta, 'historial_asistencia.csv').map((f) => ({
    pacienteId: f.paciente_id,
    fecha: f.fecha,
    estadoFinal: f.estado_final as RegistroAsistencia['estadoFinal'],
  }));

  const centros: Centro[] = leerCsv(carpeta, 'centros.csv').map((f) => ({
    centroId: f.centro_id,
    nombre: f.nombre,
    codigoDeis: f.codigo_deis,
    regionCodigo: Number(f.region_codigo),
    comunaCodigo: Number(f.comuna_codigo),
  }));

  return { citas, listaEspera, historial, centros, especialidades: cargarListaN231(carpeta, 'especialidad-subespecialidad_medica_v1.0.0.csv') };
}

/** Las listas oficiales vienen con BOM, separador ";" y columnas Código;Valor. */
export function cargarListaN231(carpeta: string, archivo: string): CodigoN231[] {
  const filas = parse(readFileSync(join(carpeta, 'codigos_n231', archivo), 'utf8'), {
    columns: true,
    bom: true,
    delimiter: ';',
    skip_empty_lines: true,
    trim: true,
  }) as Fila[];
  return filas.map((f) => ({ codigo: Number(f['Código']), valor: f['Valor'] }));
}
