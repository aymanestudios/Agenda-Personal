import { useEffect, useState } from 'react';
import { Sparkles, Trash2 } from 'lucide-react';
import { Card, CardTitle } from '@/components/ui/misc';
import { Button } from '@/components/ui/Button';
import { Field, Input, Switch } from '@/components/ui/Field';
import { useAuth } from '@/features/auth/authContext';
import { useUi } from '@/stores/uiStore';
import { useAiPreferences, useAiSettings, useAiUsage, useUpdateAiSettings } from '@/features/assistant/data';

const usd = (n: number) => `${n < 0.01 && n > 0 ? '< 0,01' : n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
const int = (n: number) => n.toLocaleString('es-ES');
const OPERATION_LABEL: Record<string, string> = {
  chat: 'Conversación',
  get_agenda: 'Consultar agenda',
  get_tasks: 'Consultar tareas',
  create_event: 'Crear eventos',
  create_task: 'Crear tareas',
  update_event: 'Modificar eventos',
  update_task: 'Modificar tareas',
  propose_task_schedule: 'Planificar',
  get_available_slots: 'Buscar huecos',
};

/** Activación con consentimiento, límite de gasto, consumo estimado y preferencias guardadas. */
export function AiSettingsCard() {
  const { mode, user } = useAuth();
  const account = mode === 'supabase' && !!user;
  const settings = useAiSettings(account);
  const update = useUpdateAiSettings();
  const usage = useAiUsage(account && !!settings.data?.enabled);
  const prefs = useAiPreferences(account);
  const toast = useUi((s) => s.toast);
  const [limit, setLimit] = useState('');

  useEffect(() => {
    if (settings.data) setLimit(settings.data.monthlyLimitUsd == null ? '' : String(settings.data.monthlyLimitUsd));
  }, [settings.data]);

  if (!account) {
    return (
      <Card>
        <CardTitle icon={Sparkles}>Kairos AI</CardTitle>
        <p className="text-sm text-muted">El asistente necesita una cuenta: trabaja con tu agenda guardada en la nube, no con los datos de este navegador.</p>
      </Card>
    );
  }

  const enabled = !!settings.data?.enabled;
  const u = usage.data;

  function saveLimit() {
    const value = limit.trim() === '' ? null : Number(limit.replace(',', '.'));
    if (value !== null && (!Number.isFinite(value) || value < 0 || value > 1000)) {
      toast('Introduce un importe entre 0 y 1000', 'error');
      return;
    }
    update.mutate({ monthlyLimitUsd: value }, { onSuccess: () => toast('Límite guardado', 'success'), onError: () => toast('No se pudo guardar', 'error') });
  }

  return (
    <Card>
      <CardTitle icon={Sparkles}>Kairos AI</CardTitle>
      <div className="flex items-start justify-between gap-4">
        <div className="text-sm">
          <p className="text-muted">
            Tus mensajes y los datos de agenda necesarios para responder (eventos, tareas, horarios) se envían a Anthropic para procesarlos.
            No se usan claves en tu dispositivo y puedes desactivarlo cuando quieras.
          </p>
        </div>
        <Switch
          checked={enabled}
          label="Activar Kairos AI"
          onChange={(v: boolean) => update.mutate({ enabled: v }, { onError: () => toast('No se pudo cambiar', 'error') })}
        />
      </div>

      {enabled && (
        <div className="mt-5 space-y-5 border-t border-line pt-5">
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Límite de gasto mensual (USD)" hint="Vacío = límite del servidor. Al llegar, el asistente se pausa hasta el mes siguiente.">
              {(id) => <Input id={id} inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="5" className="w-32" />}
            </Field>
            <Button variant="secondary" onClick={saveLimit} loading={update.isPending}>
              Guardar
            </Button>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Consumo (estimado)</p>
            {usage.isLoading ? (
              <p className="text-sm text-muted">Cargando…</p>
            ) : usage.isError ? (
              <p className="text-sm text-muted">No se pudo cargar el consumo.</p>
            ) : u ? (
              <>
                <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    ['Hoy', `${int(u.todayRequests)} peticiones`],
                    ['Este mes', `${int(u.monthRequests)} peticiones`],
                    ['Tokens del mes', int(u.inputTokens + u.outputTokens + u.cacheReadTokens + u.cacheWriteTokens)],
                    ['Coste estimado', usd(Number(u.costUsd))],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-2xl bg-surface-2 p-3">
                      <dt className="text-xs text-muted">{k}</dt>
                      <dd className="mt-0.5 font-bold tabular-nums">{v}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-2 text-xs text-muted">
                  Entrada {int(u.inputTokens)} · salida {int(u.outputTokens)} · caché leída {int(u.cacheReadTokens)} · caché escrita {int(u.cacheWriteTokens)}
                  {u.lastModel ? ` · último modelo: ${u.lastModel}` : ''}. Es una estimación con los precios oficiales; la factura real es la de tu consola de
                  Anthropic (independiente de los créditos de Claude Code).
                </p>
                {u.byOperation.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-1.5 text-xs">
                    {u.byOperation.map((o) => (
                      <li key={o.operation} className="rounded-full bg-surface-2 px-2.5 py-1">
                        {OPERATION_LABEL[o.operation] ?? o.operation}: {o.requests} · {usd(Number(o.costUsd))}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : null}
          </div>
        </div>
      )}

      <div className="mt-5 border-t border-line pt-5">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Lo que Kairos recuerda de ti</p>
        {prefs.data?.length ? (
          <ul className="space-y-1.5">
            {prefs.data.map((p) => (
              <li key={p.id} className="flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{p.key}:</span> {p.value}
                </span>
                <Button variant="ghost" size="icon" aria-label={`Olvidar ${p.key}`} onClick={() => prefs.remove.mutate(p.id)}>
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Nada guardado. Kairos solo guarda preferencias cuando se lo pides expresamente.</p>
        )}
      </div>
    </Card>
  );
}
