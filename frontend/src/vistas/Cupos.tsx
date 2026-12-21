import { useEffect, useRef, useState } from "react";
import { api, type Cupo, type EstadoCupo, type Respuesta } from "../api";
import { diaYHora, hora, NOMBRE_RESPUESTA } from "../formato";

interface Props {
  version: number;
  destacado: string | null; // cupo recién liberado desde la agenda
  onCambio: (mensaje: string, tipo?: "ok" | "error" | "aviso") => void;
}

const FILTROS: { valor: EstadoCupo | undefined; texto: string }[] = [
  { valor: "abierto", texto: "Por ofrecer" },
  { valor: "recuperado", texto: "Recuperados" },
  { valor: "perdido", texto: "Perdidos" },
  { valor: undefined, texto: "Todos" },
];

export function Cupos({ version, destacado, onCambio }: Props) {
  const [cupos, setCupos] = useState<Cupo[] | null>(null);
  const [filtro, setFiltro] = useState<EstadoCupo | undefined>("abierto");
  const [ocupado, setOcupado] = useState<string | null>(null);

  useEffect(() => {
    api
      .cupos(filtro)
      .then(setCupos)
      .catch((e: Error) => onCambio(e.message, "error"));
  }, [filtro, version, onCambio]);

  /** Ejecuta una acción sobre un cupo y reemplaza solo esa tarjeta con la respuesta. */
  const accion = async (
    cupoId: string,
    hacer: () => Promise<Cupo>,
    mensaje: (c: Cupo) => string,
  ) => {
    setOcupado(cupoId);
    try {
      const actualizado = await hacer();
      setCupos(
        (lista) =>
          lista?.map((c) => (c.cupoId === cupoId ? actualizado : c)) ?? null,
      );
      onCambio(
        mensaje(actualizado),
        actualizado.estado === "perdido" ? "aviso" : "ok",
      );
    } catch (e) {
      onCambio((e as Error).message, "error");
      api.cupos(filtro).then(setCupos); // el cupo pudo cambiar en otra pantalla
    } finally {
      setOcupado(null);
    }
  };

  const ofrecer = (c: Cupo) =>
    accion(
      c.cupoId,
      () => api.ofrecer(c.cupoId),
      (n) => `Oferta registrada: llamar a ${n.ofertaPendiente?.pacienteId}.`,
    );

  const responder = (c: Cupo, r: Respuesta) =>
    accion(
      c.cupoId,
      () => api.responder(c.ofertaPendiente!.ofertaId, r),
      (n) =>
        n.estado === "recuperado"
          ? `Cupo recuperado: ${c.ofertaPendiente?.pacienteId} quedó agendado a las ${hora(c.fechaHora)}.`
          : n.estado === "perdido"
            ? "No quedan personas en la lista para este cupo: se registró como perdido."
            : `Respuesta registrada. Siguiente: ${n.siguienteCandidato?.pacienteId}.`,
    );

  return (
    <section aria-labelledby="titulo-cupos">
      <div className="encabezado-vista">
        <h2 id="titulo-cupos">Cupos liberados</h2>
        <div className="dias" role="group" aria-label="Filtrar cupos">
          {FILTROS.map((f) => (
            <button
              key={f.texto}
              className={`boton ${filtro === f.valor ? "boton-activo" : ""}`}
              aria-pressed={filtro === f.valor}
              onClick={() => setFiltro(f.valor)}
            >
              {f.texto}
            </button>
          ))}
        </div>
      </div>
      <p className="ayuda">
        Un cupo se libera cuando una cita se cancela con 60 minutos o más de
        anticipación. Se ofrece por prioridad clínica y, a igual prioridad, a
        quien lleva más tiempo esperando.
      </p>

      {!cupos && <p className="cargando">Cargando cupos…</p>}
      {cupos?.length === 0 && (
        <p className="vacio">
          {filtro === "abierto"
            ? "No hay cupos por ofrecer. Cancela una cita en la agenda con al menos 60 minutos de anticipación."
            : "No hay cupos en esta lista."}
        </p>
      )}

      <div className="tarjetas">
        {cupos?.map((c) => (
          <TarjetaCupo
            key={c.cupoId}
            cupo={c}
            destacado={c.cupoId === destacado}
            ocupado={ocupado === c.cupoId}
            onOfrecer={() => ofrecer(c)}
            onResponder={(r) => responder(c, r)}
          />
        ))}
      </div>
    </section>
  );
}

interface TarjetaProps {
  cupo: Cupo;
  destacado: boolean;
  ocupado: boolean;
  onOfrecer: () => void;
  onResponder: (r: Respuesta) => void;
}

function TarjetaCupo({
  cupo: c,
  destacado,
  ocupado,
  onOfrecer,
  onResponder,
}: TarjetaProps) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (destacado)
      ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [destacado]);

  return (
    <article
      ref={ref}
      className={`tarjeta tarjeta-${c.estado} ${destacado ? "tarjeta-destacada" : ""}`}
      aria-labelledby={`t-${c.cupoId}`}
    >
      <header className="tarjeta-encabezado">
        <h3 id={`t-${c.cupoId}`}>
          {c.especialidadNombre} · {diaYHora(c.fechaHora)}
        </h3>
        <span className={`estado-cupo estado-cupo-${c.estado}`}>
          {TEXTO_ESTADO[c.estado](c)}
        </span>
      </header>
      <p className="tarjeta-detalle">
        {c.box} · {c.profesionalId} · {c.duracionMin} min · liberado por la
        cancelación de {c.citaOrigenId} ({diaYHora(c.liberadoEn)})
      </p>

      {c.estado === "abierto" && c.ofertaPendiente && (
        <div className="bloque bloque-llamar" role="status">
          <p>
            <strong>Llamando a {c.ofertaPendiente.pacienteId}</strong> desde las{" "}
            {hora(c.ofertaPendiente.ofrecidaEn)}. ¿Qué respondió?
          </p>
          <div className="botones">
            <button
              className="boton boton-primario"
              disabled={ocupado}
              onClick={() => onResponder("acepta")}
            >
              ✓ Aceptó
            </button>
            <button
              className="boton"
              disabled={ocupado}
              onClick={() => onResponder("rechaza")}
            >
              ✕ Rechazó
            </button>
            <button
              className="boton"
              disabled={ocupado}
              onClick={() => onResponder("no_contesta")}
            >
              ☎ No contestó
            </button>
          </div>
        </div>
      )}

      {c.estado === "abierto" && !c.ofertaPendiente && c.siguienteCandidato && (
        <div className="bloque bloque-siguiente">
          <p>
            Ofrecer a <strong>{c.siguienteCandidato.pacienteId}</strong>
            <span className="motivo"> — {c.siguienteCandidato.motivo}</span>
          </p>
          <p className="ayuda-chica">
            {c.candidatosRestantes === 1
              ? "Es la última persona disponible."
              : `${c.candidatosRestantes} personas disponibles en la lista.`}
          </p>
          <button
            className="boton boton-primario"
            disabled={ocupado}
            onClick={onOfrecer}
          >
            Ofrecer a {c.siguienteCandidato.pacienteId}
          </button>
        </div>
      )}

      {c.estado === "abierto" && c.descartados.length > 0 && (
        <details className="descartados">
          <summary>
            {c.descartados.length === 1
              ? "1 persona de la lista no puede tomar este cupo"
              : `${c.descartados.length} personas de la lista no pueden tomar este cupo`}
          </summary>
          <ul>
            {c.descartados.map((d) => (
              <li key={d.pacienteId}>
                {d.pacienteId} (prioridad {d.prioridad}): {d.motivo}
              </li>
            ))}
          </ul>
        </details>
      )}

      {c.ofertas.length > 0 && (
        <div className="historial">
          <h4>Historial de ofertas</h4>
          <ol>
            {c.ofertas.map((o) => (
              <li key={o.ofertaId}>
                {o.pacienteId}: ofrecido a las {hora(o.ofrecidaEn)} ·{" "}
                {o.respuesta
                  ? `${NOMBRE_RESPUESTA[o.respuesta]} a las ${hora(o.respondidaEn!)}`
                  : "esperando respuesta"}
              </li>
            ))}
          </ol>
        </div>
      )}
    </article>
  );
}

const TEXTO_ESTADO: Record<EstadoCupo, (c: Cupo) => string> = {
  abierto: (c) =>
    c.ofertaPendiente ? "☎ Esperando respuesta" : "● Por ofrecer",
  recuperado: (c) => `✓ Recuperado (${c.citaRecuperadaId})`,
  perdido: (c) =>
    c.motivoPerdida === "hora_cumplida"
      ? "✕ Perdido: llegó la hora"
      : "✕ Perdido: sin personas disponibles",
};
