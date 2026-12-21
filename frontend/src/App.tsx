import { useCallback, useEffect, useState } from 'react'
import { api, type Reloj as TipoReloj } from './api'
import { Reloj } from './componentes/Reloj'
import { Agenda } from './vistas/Agenda'
import { Cupos } from './vistas/Cupos'
import { Panel } from './vistas/Panel'
import { Recordatorios } from './vistas/Recordatorios'

type Vista = 'agenda' | 'recordatorios' | 'cupos' | 'panel'
type Aviso = { texto: string; tipo: 'ok' | 'error' | 'aviso' }

const VISTAS: { id: Vista; texto: string }[] = [
  { id: 'agenda', texto: 'Agenda' },
  { id: 'recordatorios', texto: 'Recordatorios' },
  { id: 'cupos', texto: 'Cupos liberados' },
  { id: 'panel', texto: 'Panel de la jefa' },
]

const vistaDesdeUrl = (): Vista => {
  const h = window.location.hash.slice(1)
  return h === 'recordatorios' || h === 'cupos' || h === 'panel' ? h : 'agenda'
}

export default function App() {
  const [vista, setVista] = useState<Vista>(vistaDesdeUrl)
  const [reloj, setReloj] = useState<TipoReloj | null>(null)
  const [version, setVersion] = useState(0) // se incrementa tras cada cambio para recargar las vistas
  const [abiertos, setAbiertos] = useState(0)
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [destacado, setDestacado] = useState<string | null>(null)

  const avisar = useCallback((texto: string, tipo: Aviso['tipo'] = 'ok') => {
    setAviso({ texto, tipo })
    if (tipo !== 'error') setVersion((v) => v + 1)
  }, [])

  useEffect(() => {
    api
      .reloj()
      .then(setReloj)
      .catch(() =>
        setAviso({
          texto: 'No se pudo conectar con la API. ¿Está corriendo el backend?',
          tipo: 'error',
        }),
      )
    api
      .cupos('abierto')
      .then((c) => setAbiertos(c.length))
      .catch(() => {})
  }, [version])

  useEffect(() => {
    if (!aviso || aviso.tipo === 'error') return
    const t = setTimeout(() => setAviso(null), 6000)
    return () => clearTimeout(t)
  }, [aviso])

  useEffect(() => {
    const alCambiar = () => setVista(vistaDesdeUrl())
    window.addEventListener('hashchange', alCambiar)
    return () => window.removeEventListener('hashchange', alCambiar)
  }, [])

  const ir = (v: Vista) => {
    window.location.hash = v
    setVista(v)
    if (v !== 'cupos') setDestacado(null)
  }

  const ajustarReloj = async (ahora: string) => {
    try {
      setReloj(await api.ajustarReloj(ahora))
      avisar('Hora simulada actualizada. Los cupos cuya hora llegó pasan a perdidos.')
    } catch (e) {
      avisar((e as Error).message, 'error')
    }
  }

  const reiniciar = async () => {
    if (!window.confirm('¿Volver a los datos iniciales? Se borran los cambios, cupos y ofertas de la demo.')) return
    setReloj(await api.reiniciar())
    avisar('Demo reiniciada: 16-12-2026, 12:00.')
  }

  const verCupo = (cupoId: string) => {
    setDestacado(cupoId)
    ir('cupos')
  }

  return (
    <>
      <a className="saltar" href="#contenido">
        Saltar al contenido
      </a>
      <header className="barra">
        <div className="barra-marca">
          <h1>Agenda ambulatoria</h1>
          <p>Centro Médico Aurora Providencia · datos 100 % ficticios</p>
        </div>
        <Reloj reloj={reloj} onAjustar={ajustarReloj} onReiniciar={reiniciar} />
      </header>

      <nav className="pestanas" aria-label="Secciones">
        {VISTAS.map((v) => (
          <a
            key={v.id}
            href={`#${v.id}`}
            className={`pestana ${vista === v.id ? 'pestana-activa' : ''}`}
            aria-current={vista === v.id ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault()
              ir(v.id)
            }}
          >
            {v.texto}
            {v.id === 'cupos' && abiertos > 0 && (
              <span className="contador" aria-label={`${abiertos} por ofrecer`}>
                {abiertos}
              </span>
            )}
          </a>
        ))}
      </nav>

      <div className="aviso-region" aria-live="polite" role="status">
        {aviso && (
          <div className={`aviso aviso-${aviso.tipo}`}>
            <span>{aviso.texto}</span>
            <button
              className="boton boton-chico boton-fantasma"
              onClick={() => setAviso(null)}
              aria-label="Cerrar aviso"
            >
              ✕
            </button>
          </div>
        )}
      </div>

      <main id="contenido" className="contenido">
        {vista === 'agenda' && <Agenda version={version} ahora={reloj?.ahora} onCambio={avisar} onVerCupo={verCupo} />}
        {vista === 'recordatorios' && <Recordatorios version={version} onCambio={avisar} onVerCupo={verCupo} />}
        {vista === 'cupos' && <Cupos version={version} destacado={destacado} onCambio={avisar} />}
        {vista === 'panel' && <Panel version={version} onCambio={avisar} />}
      </main>
    </>
  )
}
