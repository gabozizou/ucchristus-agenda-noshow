import { useEffect, useState } from "react";
import { api, type Panel as TipoPanel } from "../api";
import { diaYHora, hora, NOMBRE_RESPUESTA } from "../formato";

interface Props {
  version: number;
  onCambio: (mensaje: string, tipo?: "ok" | "error" | "aviso") => void;
}

export function Panel({ version, onCambio }: Props) {
  const [panel, setPanel] = useState<TipoPanel | null>(null);

  useEffect(() => {
    api
      .panel()
      .then(setPanel)
      .catch((e: Error) => onCambio(e.message, "error"));
  }, [version, onCambio]);

  if (!panel) return <p className="cargando">Cargando panel…</p>;
  const { cupos, motivosPerdida: m, ofertas } = panel;

  return (
    <section aria-labelledby="titulo-panel">
      <div className="encabezado-vista">
        <h2 id="titulo-panel">Panel de la jefa del centro</h2>
      </div>

      <div className="indicadores">
        <Indicador
          titulo="Cupos liberados"
          valor={cupos.liberados}
          detalle="por cancelaciones con 60 min o más"
        />
        <Indicador
          titulo="Recuperados"
          valor={cupos.recuperados}
          detalle="tomados por la lista de espera"
        />
        <Indicador
          titulo="Perdidos"
          valor={cupos.perdidos}
          detalle="nadie los tomó a tiempo"
        />
        <Indicador
          titulo="Tasa de recuperación"
          valor={
            cupos.tasaRecuperacion === null
              ? "—"
              : `${cupos.tasaRecuperacion} %`
          }
          detalle={
            cupos.abiertos
              ? `${cupos.abiertos} cupos aún abiertos (no se cuentan)`
              : "de los cupos ya cerrados"
          }
        />
      </div>

      <div className="dos-columnas">
        <div className="caja">
          <h3>¿Por qué se pierden horas?</h3>
          <table className="tabla tabla-compacta">
            <tbody>
              <tr>
                <th scope="row">Inasistencias (no se pueden recuperar)</th>
                <td>{m.noAsistio}</td>
              </tr>
              <tr>
                <th scope="row">Cancelaciones con menos de 60 min</th>
                <td>{m.cancelacionesTardias}</td>
              </tr>
              <tr>
                <th scope="row">Cupos liberados sin personas disponibles</th>
                <td>{m.sinCandidatos}</td>
              </tr>
              <tr>
                <th scope="row">Cupos que llegaron a su hora sin aceptar</th>
                <td>{m.horaCumplida}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="caja">
          <h3>Respuestas a las ofertas</h3>
          <table className="tabla tabla-compacta">
            <tbody>
              <tr>
                <th scope="row">Ofertas realizadas</th>
                <td>{ofertas.total}</td>
              </tr>
              <tr>
                <th scope="row">Aceptaron</th>
                <td>{ofertas.aceptadas}</td>
              </tr>
              <tr>
                <th scope="row">Rechazaron</th>
                <td>{ofertas.rechazadas}</td>
              </tr>
              <tr>
                <th scope="row">No contestaron</th>
                <td>{ofertas.sinRespuesta}</td>
              </tr>
              <tr>
                <th scope="row">Esperando respuesta</th>
                <td>{ofertas.pendientes}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {panel.porEspecialidad.length > 0 && (
        <div className="caja">
          <h3>Por especialidad</h3>
          <div className="tabla-contenedor">
            <table className="tabla">
              <thead>
                <tr>
                  <th scope="col">Especialidad</th>
                  <th scope="col">Liberados</th>
                  <th scope="col">Recuperados</th>
                  <th scope="col">Perdidos</th>
                </tr>
              </thead>
              <tbody>
                {panel.porEspecialidad.map((e) => (
                  <tr key={e.especialidad}>
                    <td>{e.especialidad}</td>
                    <td>{e.liberados}</td>
                    <td>{e.recuperados}</td>
                    <td>{e.perdidos}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="caja">
        <h3>Historial de ofertas</h3>
        {panel.historialOfertas.length === 0 ? (
          <p className="vacio">
            Aún no se han hecho ofertas. Libera un cupo desde la agenda y
            ofrécelo.
          </p>
        ) : (
          <div className="tabla-contenedor">
            <table className="tabla">
              <thead>
                <tr>
                  <th scope="col">Cupo</th>
                  <th scope="col">Especialidad y hora</th>
                  <th scope="col">Paciente</th>
                  <th scope="col">Ofrecido</th>
                  <th scope="col">Respuesta</th>
                </tr>
              </thead>
              <tbody>
                {panel.historialOfertas.map((o) => (
                  <tr key={o.ofertaId}>
                    <td>{o.cupoId}</td>
                    <td>
                      {o.especialidadNombre} · {diaYHora(o.cupoFechaHora)}
                    </td>
                    <td>{o.pacienteId}</td>
                    <td>{diaYHora(o.ofrecidaEn)}</td>
                    <td>
                      {o.respuesta
                        ? `${NOMBRE_RESPUESTA[o.respuesta]} (${hora(o.respondidaEn!)})`
                        : "Esperando respuesta"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

function Indicador({
  titulo,
  valor,
  detalle,
}: {
  titulo: string;
  valor: number | string;
  detalle: string;
}) {
  return (
    <div className="indicador">
      <span className="indicador-titulo">{titulo}</span>
      <strong className="indicador-valor">{valor}</strong>
      <span className="indicador-detalle">{detalle}</span>
    </div>
  );
}
