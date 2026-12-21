/**
 * Pruebas de punta a punta: la API real (NestJS + Postgres) con los datos del paquete.
 * Requiere la base levantada (docker compose up -d db). Ejecutar con: npm run test:e2e
 * Antes de cada prueba se reinicia la base, así cada flujo parte de los datos originales.
 */
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configurarApp } from '../src/configurar-app.js';
import { crearPool } from '../src/db/conexion.js';
import { migrar } from '../src/db/migrar.js';

let app: INestApplication;
const api = () => request(app.getHttpServer());

beforeAll(async () => {
  const pool = crearPool();
  await migrar(pool);
  await pool.end();
  const modulo = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = configurarApp(modulo.createNestApplication());
  await app.init();
});
afterAll(async () => app.close());
beforeEach(async () => {
  await api().post('/api/demo/reiniciar').expect(200);
});

const reloj = (ahora: string) =>
  api().put('/api/reloj').send({ ahora }).expect(200);
const cancelar = (citaId: string) =>
  api().patch(`/api/citas/${citaId}/estado`).send({ estado: 'cancelada' });
const ofrecer = (cupoId: string) => api().post(`/api/cupos/${cupoId}/ofertas`);
const responder = (ofertaId: string, respuesta: string) =>
  api().post(`/api/ofertas/${ofertaId}/respuesta`).send({ respuesta });

describe('Agenda', () => {
  it('muestra las citas del 16-12 con riesgo de inasistencia (CA5) y acciones permitidas', async () => {
    const { body } = await api()
      .get('/api/agenda?fecha=2026-12-16')
      .expect(200);
    const pac052 = body.citas.find(
      (c: { pacienteId: string }) => c.pacienteId === 'PAC-052',
    );
    expect(pac052).toMatchObject({
      riesgoInasistencia: true,
      inasistenciasRecientes: ['2026-10-05', '2026-11-20'],
    });
    expect(pac052.accionesPermitidas).toEqual([
      'confirmada',
      'cancelada',
      'no_asistio',
    ]);
    expect(body.citas[0].especialidadNombre).toBe('Cardiología'); // nombre oficial N°231
  });

  it('CA4: rechaza marcar no_asistio una cita atendida, con la regla en la respuesta', async () => {
    const { body } = await api()
      .patch('/api/citas/CIT-0001/estado')
      .send({ estado: 'no_asistio' })
      .expect(409);
    expect(body.regla).toBe('R1');
  });

  it('valida el cuerpo: un estado inventado responde 400', async () => {
    await api()
      .patch('/api/citas/CIT-0068/estado')
      .send({ estado: 'perdida' })
      .expect(400);
  });

  it('registra cada cambio de estado y mantiene el riesgo en vivo', async () => {
    await api()
      .patch('/api/citas/CIT-0049/estado')
      .send({ estado: 'no_asistio' })
      .expect(200);
    const { body } = await api().get('/api/agenda?fecha=2026-12-16');
    expect(
      body.citas.find((c: { citaId: string }) => c.citaId === 'CIT-0049')
        .estado,
    ).toBe('no_asistio');
  });
});

describe('Cupos liberados y ofertas', () => {
  it('CA3: cancelar 30 minutos antes no libera el cupo', async () => {
    await reloj('2026-12-17 09:30');
    const { body } = await cancelar('CIT-0068').expect(200);
    expect(body.cupoLiberado).toBeNull();
    const cupos = await api().get('/api/cupos').expect(200);
    expect(cupos.body).toHaveLength(0);
  });

  it('CA1 + CA2: el cupo de Cardiología va a PAC-022 y, si rechaza, pasa a PAC-014', async () => {
    const { body: cancelacion } = await cancelar('CIT-0068').expect(200);
    expect(cancelacion.cupoLiberado).toBe('CUP-0068');

    const { body: cupo } = await api().get('/api/cupos/CUP-0068').expect(200);
    expect(cupo.siguienteCandidato).toMatchObject({
      pacienteId: 'PAC-022',
      motivo: 'Prioridad Alta, en espera desde el 28-11-2026',
    });
    expect(cupo.descartados).toContainEqual(
      expect.objectContaining({
        pacienteId: 'PAC-070',
        motivo: 'Espera en otro centro',
      }),
    );

    const { body: conOferta } = await ofrecer('CUP-0068').expect(201);
    expect(conOferta.ofertaPendiente.pacienteId).toBe('PAC-022');

    const { body: trasRechazo } = await responder(
      conOferta.ofertaPendiente.ofertaId,
      'rechaza',
    ).expect(200);
    expect(trasRechazo.siguienteCandidato.pacienteId).toBe('PAC-014');

    const { body: final } = await ofrecer('CUP-0068').expect(201);
    expect(
      final.ofertas.map(
        (o: { pacienteId: string; respuesta: string | null }) => [
          o.pacienteId,
          o.respuesta,
        ],
      ),
    ).toEqual([
      ['PAC-022', 'rechaza'],
      ['PAC-014', null],
    ]);
  });

  it('Dermatología: se salta a PAC-060 porque ya tiene cita a esa hora', async () => {
    await cancelar('CIT-0088').expect(200);
    const { body } = await api().get('/api/cupos/CUP-0088').expect(200);
    expect(body.siguienteCandidato.pacienteId).toBe('PAC-061');
    expect(body.descartados).toContainEqual(
      expect.objectContaining({
        pacienteId: 'PAC-060',
        motivo: 'Ya tiene otra cita a esa hora',
      }),
    );
  });

  it('si acepta: se crea su cita en el mismo box, sale de la lista y el cupo queda recuperado', async () => {
    await cancelar('CIT-0068');
    const { body: o } = await ofrecer('CUP-0068');
    const { body: cupo } = await responder(
      o.ofertaPendiente.ofertaId,
      'acepta',
    ).expect(200);
    expect(cupo).toMatchObject({
      estado: 'recuperado',
      citaRecuperadaId: 'CIT-R0068',
    });

    const { body: agenda } = await api().get('/api/agenda?fecha=2026-12-17');
    expect(
      agenda.citas.find((c: { citaId: string }) => c.citaId === 'CIT-R0068'),
    ).toMatchObject({
      pacienteId: 'PAC-022',
      box: 'B1',
      estado: 'agendada',
      cupoOrigenId: 'CUP-0068',
    });

    // Otro cupo de Cardiología ya no se le ofrece a PAC-022: salió de la lista.
    await cancelar('CIT-0069').expect(200);
    const { body: otro } = await api().get('/api/cupos');
    const abierto = otro.find(
      (c: { estado: string }) => c.estado === 'abierto',
    );
    expect(abierto.siguienteCandidato.pacienteId).not.toBe('PAC-022');
  });

  it('R5: no se puede ofrecer dos veces a la vez ni cambiar una respuesta', async () => {
    await cancelar('CIT-0068');
    const { body: o } = await ofrecer('CUP-0068');
    expect((await ofrecer('CUP-0068').expect(409)).body.regla).toBe('R5');

    await responder(o.ofertaPendiente.ofertaId, 'no_contesta').expect(200);
    expect(
      (await responder(o.ofertaPendiente.ofertaId, 'acepta').expect(409)).body
        .regla,
    ).toBe('R5');
  });

  it('R5 con concurrencia: dos secretarias ofrecen el mismo cupo al mismo tiempo', async () => {
    await cancelar('CIT-0068');
    const resultados = await Promise.all([
      ofrecer('CUP-0068'),
      ofrecer('CUP-0068'),
    ]);
    expect(resultados.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    const { body } = await api().get('/api/cupos/CUP-0068');
    expect(body.ofertas).toHaveLength(1);
  });

  it('un cupo sin aceptar se pierde cuando llega su hora', async () => {
    await cancelar('CIT-0068');
    await reloj('2026-12-17 10:00');
    const { body } = await api().get('/api/cupos/CUP-0068');
    expect(body).toMatchObject({
      estado: 'perdido',
      motivoPerdida: 'hora_cumplida',
    });
    expect((await ofrecer('CUP-0068').expect(409)).body.regla).toBe('R5');
  });

  it('el reloj simulado no retrocede', async () => {
    await reloj('2026-12-17 08:00');
    await api()
      .put('/api/reloj')
      .send({ ahora: '2026-12-16 12:00' })
      .expect(409);
  });
});

describe('Recordatorios priorizados', () => {
  it('ordena por riesgo: PAC-052 (2 inasistencias, CA5) queda primero', async () => {
    const { body } = await api().get('/api/recordatorios').expect(200);
    expect(body.recordatorios[0]).toMatchObject({
      nivel: 'alto',
      inasistencias: ['2026-10-05', '2026-11-20'],
      cita: { pacienteId: 'PAC-052', citaId: 'CIT-0049' },
    });
    const niveles = body.recordatorios.map((r: { nivel: string }) => r.nivel);
    expect(niveles.indexOf('bajo')).toBeGreaterThan(
      niveles.lastIndexOf('alto'),
    );
  });

  it('marca como recordado una sola vez y lo muestra en la lista', async () => {
    const { body: primero } = await api()
      .post('/api/recordatorios/CIT-0049')
      .expect(200);
    expect(primero.recordadoEn).toBe('2026-12-16 12:00');
    await reloj('2026-12-16 12:15');
    const { body: segundo } = await api()
      .post('/api/recordatorios/CIT-0049')
      .expect(200);
    expect(segundo.recordadoEn).toBe('2026-12-16 12:00'); // no se sobrescribe
    const { body } = await api().get('/api/recordatorios');
    expect(body.resumen.recordados).toBe(1);
  });

  it('no permite recordar una cita que ya no está pendiente', async () => {
    await api().post('/api/recordatorios/CIT-0001').expect(409); // atendida
  });

  it('una cita cancelada sale de los recordatorios', async () => {
    await cancelar('CIT-0049').expect(200);
    const { body } = await api().get('/api/recordatorios');
    expect(
      body.recordatorios.some(
        (r: { cita: { citaId: string } }) => r.cita.citaId === 'CIT-0049',
      ),
    ).toBe(false);
  });
});

describe('Panel de la jefa', () => {
  it('cuenta liberados, recuperados y perdidos, con el historial de ofertas', async () => {
    await cancelar('CIT-0068'); // se recupera
    const { body: o } = await ofrecer('CUP-0068');
    await responder(o.ofertaPendiente.ofertaId, 'acepta');

    await cancelar('CIT-0088'); // Dermatología 11:00: se pierde al llegar su hora
    await reloj('2026-12-17 11:00');
    await cancelar('CIT-0093').expect(200); // 11:30, cancelada 30 min antes: tardía, no libera

    const { body } = await api().get('/api/panel').expect(200);
    expect(body.cupos).toMatchObject({
      liberados: 2,
      recuperados: 1,
      perdidos: 1,
      abiertos: 0,
      tasaRecuperacion: 50,
    });
    expect(body.motivosPerdida).toMatchObject({
      horaCumplida: 1,
      cancelacionesTardias: 1,
    });
    expect(body.historialOfertas).toHaveLength(1);
    expect(body.historialOfertas[0]).toMatchObject({
      pacienteId: 'PAC-022',
      respuesta: 'acepta',
    });
  });
});
