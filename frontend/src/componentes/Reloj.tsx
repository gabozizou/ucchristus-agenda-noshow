import { useState } from "react";
import type { Reloj as TipoReloj } from "../api";
import { diaYHora, sumarMinutos } from "../formato";

interface Props {
  reloj: TipoReloj | null;
  onAjustar: (ahora: string) => void;
  onReiniciar: () => void;
}

/**
 * La hora "actual" es simulada: los datos están fijados al 16-12-2026.
 * Avanzarla permite ver cómo R2 (60 minutos) y los cupos vencidos cambian la pantalla.
 */
export function Reloj({ reloj, onAjustar, onReiniciar }: Props) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState("");

  if (!reloj) return null;

  const abrir = () => {
    setValor(reloj.ahora.replace(" ", "T"));
    setEditando(true);
  };
  const guardar = (e: React.FormEvent) => {
    e.preventDefault();
    if (valor) onAjustar(valor.replace("T", " ").slice(0, 16));
    setEditando(false);
  };

  return (
    <div className="reloj" aria-label="Hora simulada">
      <span className="reloj-etiqueta">Hora simulada</span>
      <strong className="reloj-hora">{diaYHora(reloj.ahora)}</strong>
      {editando ? (
        <form onSubmit={guardar} className="reloj-form">
          <label className="solo-lectores" htmlFor="reloj-input">
            Nueva hora simulada
          </label>
          <input
            id="reloj-input"
            type="datetime-local"
            value={valor}
            min={reloj.ahora.replace(" ", "T")}
            onChange={(e) => setValor(e.target.value)}
          />
          <button type="submit" className="boton boton-primario boton-chico">
            Ir
          </button>
          <button
            type="button"
            className="boton boton-chico"
            onClick={() => setEditando(false)}
          >
            Cancelar
          </button>
        </form>
      ) : (
        <div className="reloj-acciones">
          <button
            className="boton boton-chico"
            onClick={() => onAjustar(sumarMinutos(reloj.ahora, 15))}
          >
            +15 min
          </button>
          <button
            className="boton boton-chico"
            onClick={() => onAjustar(sumarMinutos(reloj.ahora, 60))}
          >
            +1 h
          </button>
          <button className="boton boton-chico" onClick={abrir}>
            Ir a…
          </button>
          <button
            className="boton boton-chico boton-fantasma"
            onClick={onReiniciar}
          >
            Reiniciar demo
          </button>
        </div>
      )}
    </div>
  );
}
