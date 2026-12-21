// Cliente de la API. Los tipos reflejan las respuestas del backend.

export type EstadoCita = 'agendada' | 'confirmada' | 'llego' | 'atendida' | 'cancelada' | 'no_asistio'
export type EstadoCupo = 'abierto' | 'recuperado' | 'perdido'
export type Respuesta = 'acepta' | 'rechaza' | 'no_contesta'

export interface Reloj {
  ahora: string
  fechaReferencia: string
}

export interface Cita {
  citaId: string
  fechaHora: string
  duracionMin: number
  profesionalId: string
  box: string
  especialidadNombre: string
  pacienteId: string
  estado: EstadoCita
  cupoOrigenId: string | null
  riesgoInasistencia: boolean
  inasistenciasRecientes: string[]
  accionesPermitidas: EstadoCita[]
}

export interface Agenda {
  fecha: string
  ahora: string
  dias: string[]
  citas: Cita[]
}

export interface Oferta {
  ofertaId: string
  cupoId: string
  pacienteId: string
  ofrecidaEn: string
  respuesta: Respuesta | null
  respondidaEn: string | null
}

export interface Cupo {
  cupoId: string
  citaOrigenId: string
  especialidadNombre: string
  fechaHora: string
  duracionMin: number
  profesionalId: string
  box: string
  liberadoEn: string
  estado: EstadoCupo
  motivoPerdida: 'sin_candidatos' | 'hora_cumplida' | null
  citaRecuperadaId: string | null
  ofertaPendiente: Oferta | null
  siguienteCandidato: {
    pacienteId: string
    prioridad: string
    fechaIngreso: string
    motivo: string
  } | null
  candidatosRestantes: number
  descartados: { pacienteId: string; prioridad: string; motivo: string }[]
  ofertas: Oferta[]
}

export type NivelRecordatorio = 'alto' | 'medio' | 'bajo'

export interface Recordatorio {
  nivel: NivelRecordatorio
  inasistencias: string[]
  recordadoEn: string | null
  cita: Cita & { accionesPermitidas: EstadoCita[] }
}

export interface Recordatorios {
  ahora: string
  hasta: string
  resumen: { total: number; alto: number; medio: number; recordados: number }
  recordatorios: Recordatorio[]
}

export interface Panel {
  ahora: string
  cupos: {
    liberados: number
    recuperados: number
    perdidos: number
    abiertos: number
    tasaRecuperacion: number | null
  }
  motivosPerdida: {
    sinCandidatos: number
    horaCumplida: number
    cancelacionesTardias: number
    noAsistio: number
  }
  ofertas: {
    total: number
    aceptadas: number
    rechazadas: number
    sinRespuesta: number
    pendientes: number
  }
  historialOfertas: (Oferta & {
    especialidadNombre: string
    cupoFechaHora: string
  })[]
  porEspecialidad: {
    especialidad: string
    liberados: number
    recuperados: number
    perdidos: number
  }[]
}

/** Error de la API: trae la regla de negocio que se rompió, si corresponde. */
export class ErrorApi extends Error {
  readonly status: number
  readonly regla?: string

  constructor(message: string, status: number, regla?: string) {
    super(message)
    this.status = status
    this.regla = regla
  }
}

const BASE = import.meta.env.VITE_API_URL ?? '/api'

async function llamar<T>(ruta: string, opciones: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE}${ruta}`, {
    ...opciones,
    headers: { 'Content-Type': 'application/json', ...opciones.headers },
  })
  const cuerpo = await res.json().catch(() => ({}))
  if (!res.ok) {
    const mensaje = Array.isArray(cuerpo.mensaje)
      ? cuerpo.mensaje.join('. ')
      : (cuerpo.mensaje ?? `Error ${res.status}`)
    throw new ErrorApi(mensaje, res.status, cuerpo.regla)
  }
  return cuerpo as T
}

const enviar = (metodo: string, cuerpo?: unknown): RequestInit => ({
  method: metodo,
  body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
})

export const api = {
  reloj: () => llamar<Reloj>('/reloj'),
  ajustarReloj: (ahora: string) => llamar<Reloj>('/reloj', enviar('PUT', { ahora })),
  agenda: (fecha?: string) => llamar<Agenda>(`/agenda${fecha ? `?fecha=${fecha}` : ''}`),
  cambiarEstado: (citaId: string, estado: EstadoCita) =>
    llamar<{ mensaje: string; cupoLiberado: string | null }>(`/citas/${citaId}/estado`, enviar('PATCH', { estado })),
  recordatorios: () => llamar<Recordatorios>('/recordatorios'),
  marcarRecordado: (citaId: string) =>
    llamar<{ citaId: string; recordadoEn: string }>(`/recordatorios/${citaId}`, enviar('POST')),
  cupos: (estado?: EstadoCupo) => llamar<Cupo[]>(`/cupos${estado ? `?estado=${estado}` : ''}`),
  ofrecer: (cupoId: string) => llamar<Cupo>(`/cupos/${cupoId}/ofertas`, enviar('POST')),
  responder: (ofertaId: string, respuesta: Respuesta) =>
    llamar<Cupo>(`/ofertas/${ofertaId}/respuesta`, enviar('POST', { respuesta })),
  panel: () => llamar<Panel>('/panel'),
  reiniciar: () => llamar<Reloj>('/demo/reiniciar', enviar('POST')),
}
