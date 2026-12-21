import { useEffect, useState } from 'react'
import { api, type EstadoCita, type NivelRecordatorio, type Recordatorio, type Recordatorios as Tipo } from '../api'
import { ACCION_ESTADO, ICONO_ESTADO, NOMBRE_ESTADO, dia, diaYHora, fechaCorta, hora } from '../formato'

interface Props {
  version: number
  onCambio: (mensaje: string, tipo?: 'ok' | 'error' | 'aviso') => void
  onVerCupo: (cupoId: string) => void
}

const NIVEL: Record<NivelRecordatorio, { texto: string; icono: string }> = {
  alto: { texto: 'Prioridad alta', icono: '⚠' },
  medio: { texto: 'Prioridad media', icono: '◆' },
  bajo: { texto: 'Prioridad baja', icono: '○' },
}

/**
 * Lista de llamadas para recordar citas, ordenada por riesgo de inasistencia.
 * Desde aquí la secretaria también puede confirmar o cancelar: si la persona
 * cancela con 60 minutos o más, el cupo se libera y se ofrece a la lista de espera.
 */
export function Recordatorios({ version, onCambio, onVerCupo }: Props) {
  const [datos, setDatos] = useState<Tipo | null>(null)
  const [ocultarRecordados, setOcultarRecordados] = useState(false)
  const [ocupada, setOcupada] = useState<string | null>(null)

  useEffect(() => {
    api
      .recordatorios()
      .then(setDatos)
      .catch((e: Error) => onCambio(e.message, 'error'))
  }, [version, onCambio])

  const ejecutar = async (citaId: string, accion: () => Promise<void>) => {
    setOcupada(citaId)
    try {
      await accion()
    } catch (e) {
      onCambio((e as Error).message, 'error')
    } finally {
      setOcupada(null)
    }
  }

  const recordar = (r: Recordatorio) =>
    ejecutar(r.cita.citaId, async () => {
      await api.marcarRecordado(r.cita.citaId)
      onCambio(`Recordatorio registrado para ${r.cita.pacienteId}.`)
    })

  const cambiar = (r: Recordatorio, estado: EstadoCita) =>
    ejecutar(r.cita.citaId, async () => {
      if (estado === 'cancelada') {
        const ok = window.confirm(
          `¿${r.cita.pacienteId} cancela su cita de las ${hora(r.cita.fechaHora)}? No se puede deshacer.`,
        )
        if (!ok) return
      }
      const res = await api.cambiarEstado(r.cita.citaId, estado)
      if (estado === 'confirmada') await api.marcarRecordado(r.cita.citaId) // confirmar implica que se le recordó
      const mensaje =
        estado === 'confirmada' ? `${r.cita.pacienteId} confirmó su cita. Recordatorio registrado.` : res.mensaje
      onCambio(mensaje, res.cupoLiberado ? 'ok' : estado === 'cancelada' ? 'aviso' : 'ok')
      if (res.cupoLiberado) onVerCupo(res.cupoLiberado)
    })

  if (!datos) return <p className="cargando">Cargando recordatorios…</p>

  const visibles = datos.recordatorios.filter((r) => !ocultarRecordados || !r.recordadoEn)
  const { resumen } = datos

  return (
    <section aria-labelledby="titulo-recordatorios">
      <div className="encabezado-vista">
        <h2 id="titulo-recordatorios">Recordatorios priorizados</h2>
      </div>
      <p className="ayuda">
        Citas pendientes desde ahora hasta el {dia(datos.hasta)}, ordenadas para llamar primero a quienes más faltan:
        prioridad alta con 2 o más inasistencias en los últimos 90 días, media con 1. A igual prioridad, la cita más
        próxima va primero.
      </p>

      <div className="filtros">
        <label className="check">
          <input type="checkbox" checked={ocultarRecordados} onChange={(e) => setOcultarRecordados(e.target.checked)} />
          Ocultar los ya recordados
        </label>
        <p className="resumen-dia" aria-live="polite">
          {resumen.total} por recordar · {resumen.alto} prioridad alta · {resumen.medio} media · {resumen.recordados} ya
          recordados
        </p>
      </div>

      <div className="tabla-contenedor">
        <table className="tabla">
          <thead>
            <tr>
              <th scope="col">Prioridad</th>
              <th scope="col">Cita</th>
              <th scope="col">Paciente</th>
              <th scope="col">Especialidad y box</th>
              <th scope="col">Estado</th>
              <th scope="col">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((r) => (
              <tr key={r.cita.citaId} className={r.recordadoEn ? 'fila-recordada' : ''}>
                <td>
                  <span className={`insignia insignia-nivel-${r.nivel}`}>
                    <span aria-hidden="true">{NIVEL[r.nivel].icono}</span> {NIVEL[r.nivel].texto}
                  </span>
                  {r.inasistencias.length > 0 && (
                    <span className="motivo-nivel">No asistió: {r.inasistencias.map(fechaCorta).join(', ')}</span>
                  )}
                </td>
                <td className="celda-hora">{diaYHora(r.cita.fechaHora)}</td>
                <td>
                  <span className="paciente">{r.cita.pacienteId}</span>
                </td>
                <td>
                  {r.cita.especialidadNombre} · {r.cita.box}
                </td>
                <td>
                  <span className={`estado estado-${r.cita.estado}`}>
                    <span aria-hidden="true">{ICONO_ESTADO[r.cita.estado]}</span> {NOMBRE_ESTADO[r.cita.estado]}
                  </span>
                  {r.recordadoEn && <span className="recordado">✓ Recordado {hora(r.recordadoEn)}</span>}
                </td>
                <td>
                  <div className="celda-acciones">
                    {!r.recordadoEn && (
                      <button
                        className="boton boton-chico boton-primario"
                        disabled={ocupada === r.cita.citaId}
                        onClick={() => recordar(r)}
                        aria-label={`Marcar como recordado: ${r.cita.pacienteId}`}
                      >
                        Recordado
                      </button>
                    )}
                    {r.cita.accionesPermitidas.map((a) => (
                      <button
                        key={a}
                        className={`boton boton-chico ${a === 'cancelada' ? 'boton-peligro' : ''}`}
                        disabled={ocupada === r.cita.citaId}
                        onClick={() => cambiar(r, a)}
                        aria-label={`${ACCION_ESTADO[a]}: ${r.cita.pacienteId}`}
                      >
                        {ACCION_ESTADO[a]}
                      </button>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {visibles.length === 0 && <p className="vacio">No quedan citas por recordar.</p>}
      </div>
    </section>
  )
}
