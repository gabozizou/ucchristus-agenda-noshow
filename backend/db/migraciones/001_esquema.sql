-- Esquema de la agenda ambulatoria (No-show).
-- Las fechas se guardan como timestamp SIN zona horaria: son horas locales de Chile,
-- igual que en los archivos del paquete.
-- Las reglas críticas se protegen también aquí, no solo en el código:
--   R1  estados válidos (CHECK)
--   R5  ofertas que no se editan ni se borran (trigger) y una sola pendiente por cupo
--   R6  un box no puede tener dos citas activas que se crucen (EXCLUDE)

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Catálogos ---------------------------------------------------------------

CREATE TABLE centros (
  centro_id      text PRIMARY KEY,
  nombre         text NOT NULL,
  codigo_deis    text NOT NULL,
  region_codigo  smallint NOT NULL,
  comuna_codigo  integer NOT NULL
);

-- Especialidades según la Norma Técnica N°231 (código oficial y nombre oficial).
CREATE TABLE especialidades (
  codigo          smallint PRIMARY KEY,
  nombre_oficial  text NOT NULL
);

CREATE TABLE pacientes (
  paciente_id         text PRIMARY KEY,
  tipo_identificador  smallint NOT NULL  -- N°231: 7 = número de historia clínica
);

-- Reloj simulado: los datos están fijados al 16-12-2026, así que la app nunca usa now().
CREATE TABLE configuracion (
  clave  text PRIMARY KEY,
  valor  text NOT NULL
);

-- Agenda ------------------------------------------------------------------

CREATE TABLE citas (
  cita_id               text PRIMARY KEY,
  fecha_hora            timestamp NOT NULL,
  duracion_min          integer NOT NULL CHECK (duracion_min > 0),
  fin                   timestamp GENERATED ALWAYS AS (fecha_hora + duracion_min * interval '1 minute') STORED,
  profesional_id        text NOT NULL,
  box                   text NOT NULL,
  centro_id             text NOT NULL REFERENCES centros,
  especialidad_codigo   smallint NOT NULL REFERENCES especialidades,
  tipo_consulta_codigo  smallint NOT NULL,  -- N°231: 1 primera consulta, 2 seguimiento
  paciente_id           text NOT NULL REFERENCES pacientes,
  estado                text NOT NULL CHECK (estado IN ('agendada','confirmada','llego','atendida','cancelada','no_asistio')),
  cupo_origen_id        text,  -- se llena si la cita nació de un cupo recuperado

  -- R6: dos citas activas no pueden ocupar el mismo box en horarios que se crucen.
  CONSTRAINT box_sin_choque EXCLUDE USING gist (
    centro_id WITH =,
    box WITH =,
    tsrange(fecha_hora, fin) WITH &&
  ) WHERE (estado IN ('agendada','confirmada','llego','atendida'))
);

CREATE INDEX citas_por_dia ON citas (fecha_hora);
CREATE INDEX citas_por_paciente ON citas (paciente_id, fecha_hora);

-- Registro de cada cambio de estado (auditoría).
CREATE TABLE eventos_cita (
  evento_id        bigserial PRIMARY KEY,
  cita_id          text NOT NULL REFERENCES citas,
  estado_anterior  text,
  estado_nuevo     text NOT NULL,
  ocurrido_en      timestamp NOT NULL,  -- hora simulada
  libera_cupo      boolean NOT NULL DEFAULT false
);

-- Lista de espera y asistencia --------------------------------------------

CREATE TABLE lista_espera (
  entrada_id           serial PRIMARY KEY,
  paciente_id          text NOT NULL REFERENCES pacientes,
  especialidad_codigo  smallint NOT NULL REFERENCES especialidades,
  prioridad            text NOT NULL CHECK (prioridad IN ('Alta','Media','Baja')),
  prioridad_rango      smallint GENERATED ALWAYS AS (
                         CASE prioridad WHEN 'Alta' THEN 0 WHEN 'Media' THEN 1 ELSE 2 END
                       ) STORED,
  fecha_ingreso        date NOT NULL,
  centro_id            text NOT NULL REFERENCES centros,
  estado               text NOT NULL DEFAULT 'esperando' CHECK (estado IN ('esperando','asignado')),
  UNIQUE (paciente_id, especialidad_codigo, centro_id)
);

-- R3: este índice sigue exactamente el orden de la lista. Con 5.000 personas,
-- Postgres lee las primeras filas ya ordenadas en vez de ordenar toda la tabla.
CREATE INDEX lista_espera_orden ON lista_espera
  (especialidad_codigo, centro_id, prioridad_rango, fecha_ingreso, paciente_id)
  WHERE estado = 'esperando';

CREATE TABLE historial_asistencia (
  registro_id   serial PRIMARY KEY,
  paciente_id   text NOT NULL REFERENCES pacientes,
  fecha         date NOT NULL,
  estado_final  text NOT NULL CHECK (estado_final IN ('asistio','no_asistio','cancelada'))
);

CREATE INDEX historial_por_paciente ON historial_asistencia (paciente_id, fecha)
  WHERE estado_final = 'no_asistio';

-- Cupos y ofertas ---------------------------------------------------------

CREATE TABLE cupos_liberados (
  cupo_id              text PRIMARY KEY,
  cita_origen_id       text NOT NULL UNIQUE REFERENCES citas,  -- un cupo por cita cancelada
  centro_id            text NOT NULL REFERENCES centros,
  especialidad_codigo  smallint NOT NULL REFERENCES especialidades,
  fecha_hora           timestamp NOT NULL,
  duracion_min         integer NOT NULL,
  profesional_id       text NOT NULL,
  box                  text NOT NULL,
  liberado_en          timestamp NOT NULL,
  estado               text NOT NULL DEFAULT 'abierto' CHECK (estado IN ('abierto','recuperado','perdido')),
  cita_recuperada_id   text REFERENCES citas
);

ALTER TABLE citas ADD CONSTRAINT citas_cupo_origen_fk
  FOREIGN KEY (cupo_origen_id) REFERENCES cupos_liberados;

CREATE TABLE ofertas (
  oferta_id      bigserial PRIMARY KEY,
  cupo_id        text NOT NULL REFERENCES cupos_liberados,
  paciente_id    text NOT NULL REFERENCES pacientes,
  ofrecida_en    timestamp NOT NULL,
  respuesta      text CHECK (respuesta IN ('acepta','rechaza','no_contesta')),  -- NULL = pendiente
  respondida_en  timestamp,
  UNIQUE (cupo_id, paciente_id),  -- a una persona no se le ofrece dos veces el mismo cupo
  CHECK ((respuesta IS NULL) = (respondida_en IS NULL))
);

-- Una sola oferta pendiente y una sola aceptación por cupo.
CREATE UNIQUE INDEX una_pendiente_por_cupo ON ofertas (cupo_id) WHERE respuesta IS NULL;
CREATE UNIQUE INDEX una_aceptacion_por_cupo ON ofertas (cupo_id) WHERE respuesta = 'acepta';

-- R5: las ofertas no se borran, y solo se puede registrar la respuesta una vez.
CREATE FUNCTION proteger_ofertas() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'R5: las ofertas no se pueden borrar (oferta %)', OLD.oferta_id;
  END IF;
  IF OLD.respuesta IS NOT NULL THEN
    RAISE EXCEPTION 'R5: la oferta % ya tiene respuesta y no se puede cambiar', OLD.oferta_id;
  END IF;
  IF NEW.cupo_id <> OLD.cupo_id OR NEW.paciente_id <> OLD.paciente_id OR NEW.ofrecida_en <> OLD.ofrecida_en THEN
    RAISE EXCEPTION 'R5: solo se puede registrar la respuesta de la oferta %', OLD.oferta_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ofertas_solo_agregar
  BEFORE UPDATE OR DELETE ON ofertas
  FOR EACH ROW EXECUTE FUNCTION proteger_ofertas();
