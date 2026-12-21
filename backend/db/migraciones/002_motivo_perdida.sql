-- Para el panel de la jefa: por qué se perdió un cupo liberado.
--   sin_candidatos: nadie en la lista podía tomarlo (o todos rechazaron / no contestaron)
--   hora_cumplida:  llegó la hora de la cita sin que nadie lo aceptara
ALTER TABLE cupos_liberados
  ADD COLUMN motivo_perdida text CHECK (motivo_perdida IN ('sin_candidatos', 'hora_cumplida')),
  ADD CONSTRAINT perdido_con_motivo CHECK ((estado = 'perdido') = (motivo_perdida IS NOT NULL));
