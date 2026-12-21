-- Recordatorios priorizados: registro de a quién ya se le recordó su cita y cuándo.
-- Una fila por cita; marcar dos veces no duplica (ON CONFLICT DO NOTHING en la API).
CREATE TABLE recordatorios (
  cita_id       text PRIMARY KEY REFERENCES citas,
  recordado_en  timestamp NOT NULL  -- hora simulada
);
