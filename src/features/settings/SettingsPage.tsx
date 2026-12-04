import { useEffect, useMemo, useState } from 'react';
import { Cloud, Download, HardDrive, LogOut, Monitor, Moon, Smartphone, Sun, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/layout/AppShell';
import { Card, CardTitle } from '@/components/ui/misc';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Field';
import { useProfile, useUpdateProfile } from '@/hooks/useData';
import { useSettings, type ThemePreference } from '@/stores/settingsStore';
import { useAuth } from '@/features/auth/authContext';
import { useUi } from '@/stores/uiStore';
import { repository } from '@/data';
import { clearLocalData } from '@/data/localRepository';
import { defaultProfile } from '@shared/constants';
import { environmentTimeZone } from '@shared/time/zoned';
import { profilePatchSchema, firstError } from '@shared/schemas';
import { DeleteAccountCard, LocalImportCard } from './AccountCards';
import { env } from '@/config/env';
import { cn } from '@/lib/utils/cn';
import type { Profile } from '@shared/types';
import { useInstallPrompt } from './useInstallPrompt';

const THEMES: Array<{ id: ThemePreference; label: string; icon: typeof Sun }> = [
  { id: 'light', label: 'Claro', icon: Sun },
  { id: 'dark', label: 'Oscuro', icon: Moon },
  { id: 'system', label: 'Sistema', icon: Monitor },
];

function timezones(): string[] {
  try {
    const intl = Intl as typeof Intl & { supportedValuesOf?: (k: string) => string[] };
    return intl.supportedValuesOf?.('timeZone') ?? ['Europe/Madrid'];
  } catch {
    return ['Europe/Madrid'];
  }
}

export function SettingsPage() {
  const theme = useSettings((s) => s.theme);
  const setTheme = useSettings((s) => s.setTheme);
  const { data: profile } = useProfile();
  const updateProfile = useUpdateProfile();
  const { mode, user, signOut } = useAuth();
  const toast = useUi((s) => s.toast);
  const install = useInstallPrompt();
  const zones = useMemo(timezones, []);

  const [form, setForm] = useState<Profile>(profile ?? defaultProfile());
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const deviceTz = environmentTimeZone();
  useEffect(() => {
    if (profile) setForm(profile);
  }, [profile]);

  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function exportData() {
    try {
      const data = await repository.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kairos-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo exportar', 'error');
    }
  }

  function wipeLocal() {
    if (!confirmWipe) {
      setConfirmWipe(true);
      return;
    }
    clearLocalData();
    window.location.reload();
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 lg:py-10">
      <PageHeader title="Ajustes" subtitle="Personaliza Kairos a tu manera" />

      <div className="flex flex-col gap-5">
        <Card>
          <CardTitle>Apariencia</CardTitle>
          <div className="grid grid-cols-3 gap-2">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={theme === t.id}
                onClick={() => setTheme(t.id)}
                className={cn(
                  'flex flex-col items-center gap-2 rounded-2xl border p-4 text-sm font-semibold transition-colors',
                  theme === t.id
                    ? 'border-lavender-500 bg-lavender-100 text-lavender-700 dark:bg-lavender-900/50 dark:text-lavender-100'
                    : 'border-line hover:bg-surface-2',
                )}
              >
                <t.icon className="size-5" aria-hidden />
                {t.label}
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">
            El ambiente de la pantalla de inicio cambia con la hora del día sin alterar el tema elegido.
          </p>
        </Card>

        <Card>
          <CardTitle>Perfil y horario</CardTitle>
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = profilePatchSchema.safeParse({ ...form, displayName: form.displayName.trim().slice(0, 60) });
              if (!parsed.success) {
                setFormError(firstError(parsed.error));
                return;
              }
              setFormError(null);
              updateProfile.mutate(parsed.data);
            }}
          >
            {profile && profile.timezone !== deviceTz && (
              <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-sun-100 p-3 text-sm text-[#6b5200] sm:col-span-2 dark:bg-sun-500/15 dark:text-sun-100">
                <p className="flex-1">
                  Tu dispositivo está en <strong>{deviceTz}</strong> y tu perfil en <strong>{profile.timezone}</strong>. Kairos
                  muestra las horas según tu perfil.
                </p>
                <Button type="button" size="sm" variant="secondary" onClick={() => set('timezone', deviceTz)}>
                  Usar la del dispositivo
                </Button>
              </div>
            )}
            <Field label="Nombre">
              {(id) => (
                <Input id={id} value={form.displayName} placeholder="¿Cómo te llamamos?" onChange={(e) => set('displayName', e.target.value)} />
              )}
            </Field>
            <Field label="Zona horaria">
              {(id) => (
                <Select id={id} value={form.timezone} onChange={(e) => set('timezone', e.target.value)}>
                  {zones.map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Me despierto">
              {(id) => <Input id={id} type="time" value={form.wakeTime} onChange={(e) => set('wakeTime', e.target.value)} />}
            </Field>
            <Field label="Me acuesto">
              {(id) => <Input id={id} type="time" value={form.sleepTime} onChange={(e) => set('sleepTime', e.target.value)} />}
            </Field>
            <Field label="La semana empieza">
              {(id) => (
                <Select id={id} value={form.weekStartsOn} onChange={(e) => set('weekStartsOn', e.target.value === '0' ? 0 : 1)}>
                  <option value={1}>Lunes</option>
                  <option value={0}>Domingo</option>
                </Select>
              )}
            </Field>
            <Field label="Intervalo del calendario">
              {(id) => (
                <Select id={id} value={form.slotMinutes} onChange={(e) => set('slotMinutes', e.target.value === '15' ? 15 : 30)}>
                  <option value={30}>30 minutos</option>
                  <option value={15}>15 minutos</option>
                </Select>
              )}
            </Field>
            <p className="text-xs text-muted sm:col-span-2">
              La zona horaria decide qué es «hoy» y a qué hora se muestran tus eventos. Los eventos de día completo
              conservan su fecha aunque cambies de zona. El horario de despertar y dormir se usa para calcular tu tiempo libre.
            </p>
            {formError && (
              <p role="alert" className="text-sm font-medium text-coral-700 sm:col-span-2 dark:text-coral-500">
                {formError}
              </p>
            )}
            <div className="sm:col-span-2">
              <Button type="submit" loading={updateProfile.isPending}>
                Guardar cambios
              </Button>
            </div>
          </form>
        </Card>

        <Card>
          <CardTitle>Datos y cuenta</CardTitle>
          <div
            className={cn(
              'mb-4 flex gap-3 rounded-2xl p-4 text-sm',
              mode === 'local'
                ? 'bg-peach-100 text-peach-700 dark:bg-peach-700/20 dark:text-peach-100'
                : 'bg-mint-100 text-mint-700 dark:bg-mint-700/20 dark:text-mint-100',
            )}
          >
            {mode === 'local' ? <HardDrive className="size-5 shrink-0" aria-hidden /> : <Cloud className="size-5 shrink-0" aria-hidden />}
            <div>
              <p className="font-bold">{mode === 'local' ? 'Modo local' : 'Sincronizado con Supabase'}</p>
              <p className="mt-0.5 opacity-90">
                {mode === 'local'
                  ? 'Tus datos se guardan solo en este navegador. Configura Supabase (ver README) para sincronizar entre dispositivos y tener cuenta.'
                  : `Sesión iniciada como ${user?.email ?? 'usuario'}. Tus datos están protegidos con Row Level Security.`}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => void exportData()}>
              <Download className="size-4" aria-hidden /> Exportar mis datos (JSON)
            </Button>
            {mode === 'local' && (
              <Button variant="danger" onClick={wipeLocal}>
                <Trash2 className="size-4" aria-hidden />
                {confirmWipe ? '¿Seguro? Se borrará todo' : 'Borrar datos locales'}
              </Button>
            )}
            {mode === 'supabase' && (
              <Button variant="secondary" onClick={() => void signOut()}>
                <LogOut className="size-4" aria-hidden /> Cerrar sesión
              </Button>
            )}
          </div>
        </Card>

        {mode === 'supabase' && <LocalImportCard />}

        <Card>
          <CardTitle>Instalar la app</CardTitle>
          {install.installed ? (
            <p className="text-sm text-muted">Kairos ya se está ejecutando como app instalada.</p>
          ) : install.canPrompt ? (
            <Button onClick={() => void install.prompt()}>
              <Smartphone className="size-4" aria-hidden /> Instalar Kairos
            </Button>
          ) : install.isIos ? (
            <p className="text-sm text-muted">
              En iPhone o iPad: abre Kairos en Safari, pulsa <strong>Compartir</strong> y elige <strong>Añadir a pantalla de inicio</strong>.
            </p>
          ) : (
            <p className="text-sm text-muted">
              Si tu navegador lo permite, verás la opción «Instalar» en la barra de direcciones o en el menú.
            </p>
          )}
        </Card>

        <Card>
          <CardTitle>Consumo de IA</CardTitle>
          <p className="text-sm text-muted">
            El asistente llega en la Fase 2. Aquí verás peticiones, tokens, coste estimado, modelo usado y límites de gasto.
            Ahora mismo Kairos no hace ninguna llamada a IA.
          </p>
        </Card>

        {mode === 'supabase' && <DeleteAccountCard />}

        <p className="text-center text-xs text-muted">Kairos v{env.appVersion} · Fase 1.5</p>
      </div>
    </div>
  );
}
