# No-show: cupos que no se pierden (agenda ambulatoria)

Herramienta para la secretaria de admisión de un centro médico ficticio. Le permite ver la agenda del día, registrar quién llegó y quién no, y ofrecer cada cupo liberado a la persona correcta de la lista de espera, con registro de cada oferta. La jefa del centro ve cuántos cupos se liberan, cuántos se recuperan y por qué se pierden horas.

> Datos 100 % ficticios, tomados del paquete del desafío (`datos/`). La fecha de referencia es el **16-12-2026 12:00**.

**Stack:** NestJS 12 + PostgreSQL 16 (API y reglas) · React 19 + Vite (interfaz) · Vitest (pruebas) · Docker.

**Demo:** https://ucchristus-agenda-noshow.onrender.com
> Plan gratuito de Render: si nadie la usa por 15 minutos se duerme, y la primera visita tarda unos 50 segundos en despertar. Usa "Reiniciar demo" para partir desde los datos originales.

---

## Cómo ejecutar

### Opción 1: todo con un comando (recomendada)
Requiere Docker.
```bash
docker compose up --build
```
Abre **http://localhost:3000**. Al partir se crean las tablas y se carga el paquete de datos.

### Opción 2: desarrollo
Requiere Node 22 (`nvm use` toma la versión de `.nvmrc`) y Docker para la base.
```bash
docker compose up -d db

cd backend
npm install
npm run db:preparar      # crea las tablas y carga los CSV
npm run start:dev        # API en http://localhost:3000/api

cd ../frontend           # en otra terminal
npm install
npm run dev              # interfaz en http://localhost:5173
```

### Pruebas
```bash
cd backend
npm test                 # 60 pruebas de reglas (sin base de datos)
npm run test:db          # 8 pruebas de las protecciones en Postgres
npm run test:e2e         # 17 pruebas de punta a punta contra la API
```
`test:db` y `test:e2e` necesitan la base levantada (`docker compose up -d db`) y la reinician antes de correr.

### Despliegue (Render)
La demo usa el mismo `Dockerfile`: una sola imagen compila la interfaz y la API, y la API sirve ambas en el mismo puerto.
- **Base de datos:** Render Postgres 16 (plan Free).
- **Servicio web:** tipo Docker, en la misma región que la base, con la variable `DATABASE_URL` (URL interna de la base) y chequeo de salud en `/api/salud`.
- **Al partir:** aplica las migraciones y, si la base está vacía, carga el paquete de datos.
- **Cada push a `main`** vuelve a desplegar.

### Recorrido sugerido (CA1 y CA2)
1. **Reiniciar demo**, en la barra superior.
2. Agenda → **jue 17 dic** → cancelar a **PAC-200, 10:00**. Se libera el cupo y la app lleva a la pantalla de cupos.
3. El sistema sugiere a **PAC-022** (prioridad Alta, en espera desde el 28-11) y muestra que PAC-070 se descarta por esperar en otro centro.
4. **Ofrecer** → **Rechazó**. La siguiente persona sugerida es **PAC-014**. **Ofrecer** → **Aceptó**. Se crea su cita en el mismo box.
5. **Panel de la jefa**: 1 cupo liberado, 1 recuperado y el historial con las 2 ofertas.

**Recordatorios:** en la pestaña **Recordatorios**, PAC-052 (el caso de CA5) aparece primero, con prioridad alta y sus dos inasistencias. Desde ahí se puede marcar como recordado, confirmar o cancelar; si la persona cancela con 60 minutos o más, el cupo se libera y se ofrece a la lista de espera.

Con **+15 min / +1 h** en la hora simulada se ve, por ejemplo, que un cupo sin aceptar se pierde cuando llega su hora. Las mismas llamadas a la API están en `backend/api.http`.

---

## Arquitectura

```
frontend/ (React)  ──HTTP /api──▶  backend/ (NestJS)
                                    ├─ agenda/dominio/    reglas R1–R7: funciones puras, sin base de datos
                                    ├─ agenda/servicio    flujos: lee, decide con el dominio, guarda en una transacción
                                    ├─ agenda/repositorio todo el SQL
                                    └─ db/                migraciones SQL, carga del paquete
                                           │
                                     PostgreSQL 16 ── restricciones que también protegen R1, R5 y R6
```

- **Las reglas viven en el dominio** (`backend/src/agenda/dominio/`), como funciones puras. Se prueban sin base de datos, y la API y las pruebas usan exactamente el mismo código.
- **La base también protege las reglas críticas.** Aunque alguien se salte la API, no puede romperlas:
  - `EXCLUDE` impide dos citas activas que se crucen en el mismo box (R6).
  - Índices únicos impiden dos ofertas pendientes por cupo y ofrecer dos veces el mismo cupo a la misma persona (R5).
  - Un trigger impide borrar ofertas o cambiar una respuesta ya registrada (R5).
  - `CHECK` restringe los estados válidos (R1).
- **Concurrencia.** Cada cambio corre en una transacción con la fila bloqueada (`SELECT … FOR UPDATE`). Si dos secretarias ofrecen el mismo cupo al mismo tiempo, una oferta pasa y la otra recibe 409. Hay una prueba e2e para eso.
- **El servidor decide a quién ofrecer.** La interfaz no envía el paciente: pide "ofrecer al siguiente" y la API aplica R3–R5.
- **Reloj simulado.** Los datos están fijados al 16-12-2026, así que la app nunca usa la hora real. La "hora actual" se guarda en la tabla `configuracion` y solo avanza.

## Cómo se cumple cada regla

| Regla | Código | Base de datos | Pruebas |
|---|---|---|---|
| R1 transiciones | `estados-cita.ts` (tabla de transiciones) | `CHECK` de estados | 17 casos permitidos/rechazados, CA4 |
| R2 liberar cupo | `liberaCupo`: solo `cancelada` con ≥ 60 min | — | 60 min exactos sí libera, 59 no; CA3 |
| R3 orden | `compararListaEspera`: prioridad → ingreso → id | índice `lista_espera_orden` | CA1 |
| R4 elegibles | `evaluarParaCupo`: misma especialidad y centro, sin otra cita que se cruce | — | ejemplos PAC-070 y PAC-060 |
| R5 ofertas | `crearOferta`, `registrarRespuesta` | índices únicos + trigger | CA2, concurrencia |
| R6 box | `validarBoxLibre` (intervalo completo) | `EXCLUDE USING gist` | cruce parcial, cupo reutilizado |
| R7 riesgo | `tieneRiesgoInasistencia`: ≥ 2 en [ref − 90 días, ref] | — | día 90 cuenta, 91 no; CA5 |
| Recordatorios (suma) | `priorizarRecordatorios`: nivel → más inasistencias → cita más próxima | tabla `recordatorios` | orden, ventana de 90 días, solo pendientes |

Los criterios CA1–CA5 y los dos ejemplos adicionales se leen directamente de `datos/ejemplos_aceptacion.json` (`aceptacion.spec.ts`). Una prueba también verifica que los datos del paquete no traen choques de box.

## Decisiones y supuestos

- **Agendada → llegó no se permite.** R1 dice "agendada → confirmada → llegó": primero hay que confirmar.
- **60 minutos exactos sí liberan el cupo** ("faltan 60 minutos o más").
- **R4 revisa cualquier cita que se cruce**, de cualquier especialidad y aunque no empiece a la misma hora: una cita a las 09:45 de 30 minutos choca con un cupo a las 10:00. Así se interpreta el ejemplo de PAC-060 en Dermatología.
- **"No contestó" cuenta como respuesta.** La persona no vuelve a recibir ese mismo cupo, y el cupo pasa a la siguiente.
- **Si acepta:** se crea su cita (`CIT-R####`) en el mismo horario, box y profesional, registrada como primera consulta (código N°231: 1). Sale de la lista de espera y el cupo queda como recuperado.
- **Un cupo se pierde** si nadie lo acepta antes de su hora o si no quedan personas disponibles. El motivo queda guardado para el panel.
- **El riesgo de inasistencia** considera el historial y también las inasistencias marcadas hoy en la agenda, así se actualiza en vivo. Por eso PAC-239 aparece en riesgo.
- **La agenda no trae centro:** según el LEEME, todas sus citas son de CEN-01.
- **Las 5 citas que ya vienen canceladas no generan cupo**, porque no se sabe a qué hora se cancelaron.
- **Recordatorios priorizados:** la lista muestra las citas pendientes desde la hora simulada hasta el final del día siguiente. El nivel usa la misma regla y ventana de R7: alto con 2 o más inasistencias en 90 días, medio con 1 y bajo sin inasistencias. Es una regla transparente a propósito: la secretaria entiende por qué llama primero a alguien. Confirmar desde la lista registra también el recordatorio.
- **Códigos N°231:** las especialidades se cruzan por código y se muestra el nombre oficial ("Traumatología y Ortopedia", "Psiquiatría Adulto"), no el texto del CSV.

## Pregunta del Build Day: ¿y si la lista de espera tuviera 5.000 personas?

- **Leer la lista sigue siendo barato.** El índice `lista_espera_orden (especialidad, centro, prioridad, fecha_ingreso, paciente_id)` sigue exactamente el orden de R3. Postgres lee las filas ya ordenadas y no ordena la tabla, y una prueba lo verifica con el plan de la consulta. Además, al filtrar por especialidad, cada cupo revisa solo una parte de las 5.000.
- **Qué cambiaría.** Hoy la API trae a todas las personas de la especialidad y aplica R4 en memoria. Con 5.000 en total no pesa: son milisegundos. Con cientos de miles, movería R4 al SQL (`NOT EXISTS` sobre citas que se cruzan, más `LIMIT 1`) para traer solo al siguiente candidato, y mantendría la función de dominio como referencia en las pruebas.
- **El problema real no es técnico.** Con 5.000 personas, el orden por fecha de ingreso puede dejar esperando por meses a quienes tienen prioridad Media o Baja, y las de prioridad Alta siempre van primero. Una mejora sería subir de prioridad a quien espera demasiado. Eso se decide con el equipo clínico, no en el código.
- **Operación.** Con más volumen también hay más secretarias a la vez. El bloqueo por cupo (`FOR UPDATE`) y los índices únicos ya evitan ofrecer el mismo cupo dos veces.

## Fuera de alcance y mejoras posibles

- Sin login ni roles: el enunciado lo deja fuera de alcance.
- No se envían llamadas ni mensajes. La secretaria llama y registra la respuesta.
- **Recordatorios con un modelo predictivo:** se descartó a propósito. Con más historial, un modelo podría estimar la probabilidad de inasistencia, pero antes habría que validarlo con datos reales; para este alcance, una regla clara se explica y se audita mejor.
- R1 permite marcar "no asistió" antes de la hora de la cita. Se podría exigir que la hora haya llegado.
- Pruebas automáticas de la interfaz: la interfaz se validó con un recorrido en navegador (escritorio y celular), pero no tiene pruebas propias.

## Uso de IA y cómo la validé

Usé **Claude (Anthropic)** como asistente de programación. Generó la mayor parte del código, las pruebas y el borrador de este README. Mi trabajo fue dirigir, revisar, ejecutar y decidir:

- **Elegí el problema** comparando cuatro opciones según lo que podía construir y defender en el plazo, y elegí el stack (NestJS, Postgres, React), que es el que uso a diario.
- **Avancé por etapas con commits revisados:** reglas → base de datos → API → interfaz → despliegue. Antes de cada commit revisé qué cambiaba.
- **Revisé y acepté las interpretaciones** de las reglas ambiguas (listadas en "Decisiones y supuestos"). La IA las detectó al analizar los datos; por ejemplo, que R4 cruza especialidades y que los nombres del CSV no coinciden con la N°231.
- **Lo ejecuté en mi entorno y lo desplegué en Render**: creé la base y el servicio web siguiendo la configuración que propuso la IA (Docker, misma región, variable `DATABASE_URL`, chequeo de salud), y resolví los problemas de entorno que aparecieron (versión de Node, credenciales de Docker, dependencias).

**Cómo validé lo generado:**
- **Pruebas como contrato:** los criterios de aceptación se leen del JSON oficial del paquete, no de valores copiados a mano. Las reglas tienen casos borde explícitos (60 y 59 minutos, día 90 y 91, cruce parcial de horarios). Son 85 pruebas en total.
- **La base de datos como segunda línea:** pruebas directas contra Postgres confirman que se rechaza un box doble, una oferta borrada, una respuesta cambiada y una segunda oferta pendiente.
- **Ejecución real:** recorrí el flujo completo en local, en Docker y en la demo publicada.
- **Errores encontrados y corregidos:** una prueba del panel usaba una cita que sí liberaba cupo; las pruebas de base de datos dependían del orden de ejecución; la tabla de la agenda se descuadraba; faltaba el `.dockerignore`, que dejaba entrar `node_modules` del Mac a la imagen.
- **Limpieza de la plantilla:** quité un módulo de NestJS que enviaba telemetría a un servicio externo.
