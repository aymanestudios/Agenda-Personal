import { expect, test, type Page, type Route } from '@playwright/test';

// Asistente con RED SIMULADA: ni Supabase ni Anthropic reales, coste cero.
// La app arranca en modo cuenta contra una URL falsa (ver playwright.config.ts, proyecto «asistente»);
// aquí se responden la sesión, las tablas, el resumen de consumo y la Edge Function (SSE).

const API = 'http://127.0.0.1:54399';
const USER_ID = 'e2e00000-0000-4000-8000-000000000001';
const CONV_ID = 'e2e00000-0000-4000-8000-0000000000c1';

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const exp = Math.floor(Date.now() / 1000) + 86_400;
const user = { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'e2e@kairos.test', app_metadata: {}, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' };
const session = {
  access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER_ID, role: 'authenticated', exp })}.firma`,
  refresh_token: 'e2e-refresh',
  token_type: 'bearer',
  expires_in: 86_400,
  expires_at: exp,
  user,
};
const profile = {
  id: USER_ID, display_name: 'E2E', timezone: 'Europe/Madrid', wake_time: '08:00', sleep_time: '23:00',
  week_starts_on: 1, slot_minutes: 30, ai_enabled: true, ai_monthly_limit_usd: null,
};
const summary = { todayRequests: 0, monthRequests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, lastModel: null, byOperation: [] };

const tomorrow = (h: number) => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(h, 0, 0, 0);
  return d.toISOString();
};
const sse = (events: Array<[string, unknown]>) => events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join('');

type ChatBody = { type: string; requestId?: string; conversationId?: string | null; message?: string; actionId?: string; decision?: string };
type Reply = { status: number; body: string; sse?: boolean };

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

async function mockBackend(page: Page, assistant: (b: ChatBody, auth: string | null) => Reply) {
  const calls: Array<{ body: ChatBody; auth: string | null }> = [];
  await page.addInitScript(
    ([key, value]) => localStorage.setItem(key!, value!),
    ['sb-127-auth-token', JSON.stringify(session)],
  );
  await page.route(`${API}/**`, async (route: Route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const url = new URL(req.url());
    const json = (status: number, data: unknown) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(data) });

    if (url.pathname === '/functions/v1/assistant') {
      const body = req.postDataJSON() as ChatBody;
      const auth = req.headers()['authorization'] ?? null;
      calls.push({ body, auth });
      const r = assistant(body, auth);
      return route.fulfill({
        status: r.status,
        headers: { ...cors, 'content-type': r.sse ? 'text/event-stream' : 'application/json' },
        body: r.body,
      });
    }
    if (url.pathname.startsWith('/auth/v1/user')) return json(200, user);
    if (url.pathname.startsWith('/auth/v1/')) return json(200, {});
    if (url.pathname === '/rest/v1/rpc/ai_usage_summary') return json(200, summary);
    if (url.pathname.startsWith('/rest/v1/rpc/')) return json(200, null);

    const table = url.pathname.replace('/rest/v1/', '');
    const rows: unknown[] =
      table === 'profiles' ? [profile] : table === 'conversations' && calls.some((c) => c.body.type === 'chat') ? [{ id: CONV_ID, title: 'Prueba', updated_at: new Date().toISOString() }] : [];
    const wantsObject = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    return json(200, wantsObject ? (rows[0] ?? null) : rows);
  });
  return calls;
}

async function send(page: Page, text: string) {
  const box = page.getByLabel('Escribe a Kairos');
  await expect(box).toBeEnabled();
  await box.fill(text);
  await box.press('Enter');
}

const eventCard = (title: string, start: string, end: string) => ({
  kind: 'event', action: 'created', actionId: 'act-1',
  event: { id: 'ev-1', title, start, end, allDay: false, minutes: 120, categoryName: null, color: null, reminders: [], location: null, recurring: false },
});

test('crea un evento por chat (SSE), muestra la actividad y la tarjeta, y continúa en la misma conversación', async ({ page }) => {
  const calls = await mockBackend(page, (b) => {
    if (b.type !== 'chat') return { status: 400, body: '{}' };
    if (!b.conversationId) {
      return {
        status: 200, sse: true,
        body: sse([
          ['meta', { conversationId: CONV_ID, requestId: b.requestId }],
          ['status', { type: 'status', tool: 'create_event', label: 'Creando evento' }],
          ['tool_done', { type: 'tool_done', tool: 'create_event', ok: true }],
          ['card', { type: 'card', card: eventCard('Estudiar', tomorrow(10), tomorrow(12)) }],
          ['text', { type: 'text', delta: 'Hecho: mañana estudias ' }],
          ['text', { type: 'text', delta: 'de 10:00 a 12:00.' }],
          ['done', { type: 'done', text: 'Hecho', stopped: 'done', invalidate: ['events'], costUsd: 0.0002, model: 'claude-haiku-5-5' }],
        ]),
      };
    }
    return {
      status: 200, sse: true,
      body: sse([
        ['meta', { conversationId: CONV_ID, requestId: b.requestId }],
        ['text', { type: 'text', delta: 'Movido a las 11:00.' }],
        ['done', { type: 'done', text: 'Movido', stopped: 'done', invalidate: ['events'], costUsd: 0.0001, model: 'claude-haiku-5-5' }],
      ]),
    };
  });

  await page.goto('/asistente');
  await expect(page.getByText('Disponible')).toBeVisible();
  await send(page, 'Mañana tengo que estudiar de diez a doce');

  await expect(page.getByText('Hecho: mañana estudias de 10:00 a 12:00.')).toBeVisible();
  await expect(page.getByText('Creando evento')).toBeVisible();
  await expect(page.getByText('Estudiar', { exact: true })).toBeVisible();

  // Seguridad del cliente: solo viaja la sesión del usuario, nunca claves del proveedor.
  expect(calls[0]!.auth).toBe(`Bearer ${session.access_token}`);
  expect(JSON.stringify(calls[0]!.body)).not.toMatch(/sk-ant|anthropic/i);
  expect(calls[0]!.body.conversationId ?? null).toBeNull();

  // Continuidad: el segundo mensaje va a la misma conversación.
  await send(page, 'Mejor a las once');
  await expect(page.getByText('Movido a las 11:00.')).toBeVisible();
  expect(calls[1]!.body.conversationId).toBe(CONV_ID);
  expect(calls[1]!.body.requestId).not.toBe(calls[0]!.body.requestId);
});

test('un conflicto pide confirmación y solo se aplica al pulsar Confirmar', async ({ page }) => {
  const calls = await mockBackend(page, (b) => {
    if (b.type === 'decide') {
      return { status: 200, body: JSON.stringify({ ok: true, status: 'applied', summary: 'Evento creado', cards: [], touched: { events: true, tasks: false } }) };
    }
    return {
      status: 200, sse: true,
      body: sse([
        ['meta', { conversationId: CONV_ID, requestId: b.requestId }],
        ['status', { type: 'status', tool: 'create_event', label: 'Creando evento' }],
        ['tool_done', { type: 'tool_done', tool: 'create_event', ok: true }],
        ['card', { type: 'card', card: {
          kind: 'confirmation', actionId: 'act-conf', title: 'Crear «Reunión»',
          changes: [{ op: 'create', label: 'Reunión', detail: 'mañana 10:00–11:00' }],
          conflicts: [{ title: 'Clase de inglés', start: tomorrow(10), end: tomorrow(11) }],
          expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
        } }],
        ['text', { type: 'text', delta: 'Coincide con otra cosa. ¿Lo creo igualmente?' }],
        ['done', { type: 'done', text: '', stopped: 'done', invalidate: [], costUsd: 0.0002, model: 'claude-haiku-5-5' }],
      ]),
    };
  });

  await page.goto('/asistente');
  await send(page, 'Ponme una reunión mañana a las diez');
  await expect(page.getByText('Necesita tu confirmación')).toBeVisible();
  await expect(page.getByText('Clase de inglés', { exact: false })).toBeVisible();
  expect(calls.filter((c) => c.body.type === 'decide')).toHaveLength(0);

  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByText('Evento creado')).toBeVisible();
  const decide = calls.find((c) => c.body.type === 'decide')!;
  expect(decide.body).toMatchObject({ actionId: 'act-conf', decision: 'accept' });
});

test('límites de gasto: el aviso del servidor se muestra y no hay respuesta inventada', async ({ page }) => {
  let n = 0;
  await mockBackend(page, () => {
    n++;
    return n === 1
      ? { status: 402, body: JSON.stringify({ error: { code: 'budget_exceeded', message: 'Has alcanzado tu límite de gasto mensual en IA. Puedes subirlo en Ajustes.' } }) }
      : { status: 503, body: JSON.stringify({ error: { code: 'global_budget', message: 'El asistente está en pausa este mes por el límite de gasto de la aplicación.' } }) };
  });

  await page.goto('/asistente');
  await send(page, 'Hola');
  await expect(page.getByText('Has alcanzado tu límite de gasto mensual en IA.', { exact: false })).toBeVisible();
  await send(page, 'Hola otra vez');
  await expect(page.getByText('El asistente está en pausa este mes', { exact: false })).toBeVisible();
});

test('si el servidor corta por el tope de la petición, se avisa de que lo hecho está guardado', async ({ page }) => {
  await mockBackend(page, (b) => ({
    status: 200, sse: true,
    body: sse([
      ['meta', { conversationId: CONV_ID, requestId: b.requestId }],
      ['status', { type: 'status', tool: 'create_task', label: 'Creando tarea' }],
      ['tool_done', { type: 'tool_done', tool: 'create_task', ok: true }],
      ['error', { code: 'budget', message: 'Esta petición ha llegado a su tope de gasto', done: ['create_task'] }],
      ['done', { type: 'done', text: '', stopped: 'limit', invalidate: ['tasks'], costUsd: 0.05, model: 'claude-haiku-5-5' }],
    ]),
  }));

  await page.goto('/asistente');
  await send(page, 'Crea veinte tareas');
  await expect(page.getByText('Lo que ya se hizo se ha guardado', { exact: false })).toBeVisible();
});
