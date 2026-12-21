import { useEffect, useMemo, useState } from "react";
import {
  api,
  type Agenda as TipoAgenda,
  type Cita,
  type EstadoCita,
} from "../api";
import {
  ACCION_ESTADO,
  ICONO_ESTADO,
  NOMBRE_ESTADO,
  dia,
  fechaCorta,
  hora,
} from "../formato";

interface Props {
  version: number; // cambia cuando algo se modifica en otra parte, para recargar
  ahora: string | undefined;
  onCambio: (mensaje: string, tipo?: "ok" | "error" | "aviso") => void;
  onVerCupo: (cupoId: string) => void;
}

/** Estos cambios no se pueden deshacer: se piden con confirmación. */
const REQUIERE_CONFIRMAR: EstadoCita[] = ["cancelada", "no_asistio"];

export function Agenda({ version, ahora, onCambio, onVerCupo }: Props) {
  const [agenda, setAgenda] = useState<TipoAgenda | null>(null);
  const [fecha, setFecha] = useState<string | undefined>();
  const [profesional, setProfesional] = useState("");
  const [soloActivas, setSoloActivas] = useState(false);
  const [ocupada, setOcupada] = useState<string | null>(null);

  useEffect(() => {
    api
      .agenda(fecha)
      .then(setAgenda)
      .catch((e: Error) => onCambio(e.message, "error"));
  }, [fecha, version, onCambio]);

  const profesionales = useMemo(
    () =>
      [
        ...new Set(
          agenda?.citas.map(
            (c) => `${c.profesionalId}|${c.box}|${c.especialidadNombre}`,
          ),
        ),
      ].sort(),
    [agenda],
  );

  const visibles = useMemo(
    () =>
      (agenda?.citas ?? []).filter(
        (c) =>
          (!profesional || c.profesionalId === profesional) &&
          (!soloActivas ||
            !["cancelada", "no_asistio", "atendida"].includes(c.estado)),
      ),
    [agenda, profesional, soloActivas],
  );

  const cambiar = async (cita: Cita, estado: EstadoCita) => {
    if (REQUIERE_CONFIRMAR.includes(estado)) {
      const ok = window.confirm(
        `¿Marcar la cita de ${cita.pacienteId} (${hora(cita.fechaHora)}) como "${NOMBRE_ESTADO[estado]}"? No se puede deshacer.`,
      );
      if (!ok) return;
    }
    setOcupada(cita.citaId);
    try {
      const r = await api.cambiarEstado(cita.citaId, estado);
      onCambio(
        r.mensaje,
        r.cupoLiberado ? "ok" : estado === "cancelada" ? "aviso" : "ok",
      );
      if (r.cupoLiberado) onVerCupo(r.cupoLiberado);
    } catch (e) {
      onCambio((e as Error).message, "error");
    } finally {
      setOcupada(null);
    }
  };

  if (!agenda) return <p className="cargando">Cargando agenda…</p>;

  const resumen = contar(agenda.citas);

  return (
    <section aria-labelledby="titulo-agenda">
      <div className="encabezado-vista">
        <h2 id="titulo-agenda">Agenda del día</h2>
        <div className="dias" role="group" aria-label="Elegir día">
          {agenda.dias.map((d) => (
            <button
              key={d}
              className={`boton ${d === agenda.fecha ? "boton-activo" : ""}`}
              aria-pressed={d === agenda.fecha}
              onClick={() => setFecha(d)}
            >
              {dia(d)}
              {ahora?.startsWith(d) && (
                <span className="etiqueta-hoy">hoy</span>
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="filtros">
        <label>
          Profesional y box
          <select
            value={profesional}
            onChange={(e) => setProfesional(e.target.value)}
          >
            <option value="">Todos</option>
            {profesionales.map((p) => {
              const [id, box, esp] = p.split("|");
              return (
                <option key={p} value={id}>
                  {id} · {box} · {esp}
                </option>
              );
            })}
          </select>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={soloActivas}
            onChange={(e) => setSoloActivas(e.target.checked)}
          />
          Solo citas pendientes
        </label>
        <p className="resumen-dia" aria-live="polite">
          {resumen.total} citas · {resumen.pendientes} pendientes ·{" "}
          {resumen.riesgo} con riesgo de inasistencia
        </p>
      </div>

      <div className="tabla-contenedor">
        <table className="tabla">
          <thead>
            <tr>
              <th scope="col">Hora</th>
              <th scope="col">Box</th>
              <th scope="col">Profesional</th>
              <th scope="col">Especialidad</th>
              <th scope="col">Paciente</th>
              <th scope="col">Estado</th>
              <th scope="col">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((c) => (
              <tr key={c.citaId} className={`fila-${c.estado}`}>
                <td className="celda-hora">{hora(c.fechaHora)}</td>
                <td>{c.box}</td>
                <td>{c.profesionalId}</td>
                <td>{c.especialidadNombre}</td>
                <td>
                  <span className="paciente">{c.pacienteId}</span>
                  {c.riesgoInasistencia && (
                    <span
                      className="insignia insignia-riesgo"
                      title={`No asistió: ${c.inasistenciasRecientes.map(fechaCorta).join(", ")}`}
                    >
                      ⚠ Riesgo de inasistencia
                      <span className="solo-lectores">
                        : no asistió el{" "}
                        {c.inasistenciasRecientes
                          .map(fechaCorta)
                          .join(" y el ")}
                      </span>
                    </span>
                  )}
                  {c.cupoOrigenId && (
                    <span className="insignia insignia-recuperado">
                      ↺ Cupo recuperado
                    </span>
                  )}
                </td>
                <td>
                  <span className={`estado estado-${c.estado}`}>
                    <span aria-hidden="true">{ICONO_ESTADO[c.estado]}</span>{" "}
                    {NOMBRE_ESTADO[c.estado]}
                  </span>
                </td>
                <td>
                  <div className="celda-acciones">
                    {c.accionesPermitidas.map((a) => (
                      <button
                        key={a}
                        className={`boton boton-chico ${REQUIERE_CONFIRMAR.includes(a) ? "boton-peligro" : ""}`}
                        disabled={ocupada === c.citaId}
                        onClick={() => cambiar(c, a)}
                        aria-label={`${ACCION_ESTADO[a]}: ${c.pacienteId} a las ${hora(c.fechaHora)}`}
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
        {visibles.length === 0 && (
          <p className="vacio">No hay citas con estos filtros.</p>
        )}
      </div>
    </section>
  );
}

function contar(citas: Cita[]) {
  return {
    total: citas.length,
    pendientes: citas.filter(
      (c) => c.estado === "agendada" || c.estado === "confirmada",
    ).length,
    riesgo: citas.filter(
      (c) =>
        c.riesgoInasistencia &&
        (c.estado === "agendada" || c.estado === "confirmada"),
    ).length,
  };
}
