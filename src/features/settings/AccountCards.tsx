import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CloudUpload, Trash2 } from 'lucide-react';
import { Card, CardTitle } from '@/components/ui/misc';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/features/auth/authContext';
import { useUi } from '@/stores/uiStore';
import { getSupabase } from '@/data/supabaseClient';
import { IMPORT_FLAG, hasLocalData, previewLocalImport, runLocalImport, type ImportPreview } from '@/data/importLocal';
import { logError } from '@/lib/utils/logger';

/** Importar los datos del Modo local a la cuenta (vista previa → confirmación → sin duplicados). */
export function LocalImportCard() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useUi((s) => s.toast);
  const [available] = useState(() => hasLocalData());
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (user) setDone(localStorage.getItem(IMPORT_FLAG(user.id)));
  }, [user]);

  if (!available || !user) return null;

  async function openPreview() {
    setBusy(true);
    try {
      const sb = await getSupabase();
      if (!sb) return;
      setPreview(await previewLocalImport(sb));
    } catch (e) {
      logError('import.preview', e);
      toast('No se pudo preparar la importación. Revisa tu conexión.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!user) return;
    setBusy(true);
    try {
      const sb = await getSupabase();
      if (!sb) return;
      const res = await runLocalImport(sb, user.id);
      await qc.invalidateQueries();
      setDone(new Date().toISOString());
      setPreview(null);
      toast(`Importados ${res.tasks} tareas y ${res.events} eventos`, 'success');
    } catch (e) {
      logError('import.run', e);
      toast('La importación no se completó. Puedes reintentarla: no se duplicará nada.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardTitle icon={CloudUpload}>Datos de este navegador</CardTitle>
      <p className="text-sm text-muted">
        Tienes datos guardados en Modo local en este navegador. Puedes copiarlos a tu cuenta; los datos locales no se borran.
        {done && ' Ya hiciste una importación: repetirla no crea duplicados.'}
      </p>
      <Button variant="soft" className="mt-3" onClick={() => void openPreview()} loading={busy && !preview}>
        <CloudUpload className="size-4" aria-hidden /> Revisar e importar
      </Button>

      <Modal
        open={!!preview}
        onClose={() => setPreview(null)}
        title="Importar datos locales"
        description="Revisa qué se va a copiar a tu cuenta"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPreview(null)}>
              Cancelar
            </Button>
            <Button onClick={() => void confirm()} loading={busy}>
              Importar
            </Button>
          </>
        }
      >
        {preview && (
          <ul className="flex flex-col gap-2 text-sm">
            <li className="rounded-xl bg-surface-2/60 p-3">
              <strong>{preview.tasks.total - preview.tasks.duplicates}</strong> tareas nuevas
              {preview.tasks.duplicates > 0 && <span className="text-muted"> · {preview.tasks.duplicates} ya existen y se omiten</span>}
            </li>
            <li className="rounded-xl bg-surface-2/60 p-3">
              <strong>{preview.events.total - preview.events.duplicates}</strong> eventos nuevos
              {preview.events.duplicates > 0 && <span className="text-muted"> · {preview.events.duplicates} ya existen y se omiten</span>}
            </li>
            {preview.categoriesToCreate.length > 0 && (
              <li className="rounded-xl bg-surface-2/60 p-3">Categorías nuevas: {preview.categoriesToCreate.join(', ')}</li>
            )}
            <li className="text-xs text-muted">Las categorías con el mismo nombre se reutilizan. Los datos del navegador se conservan.</li>
          </ul>
        )}
      </Modal>
    </Card>
  );
}

/** Eliminar la cuenta y todos sus datos. Requiere escribir ELIMINAR. Solo afecta a la cuenta con sesión. */
export function DeleteAccountCard() {
  const { signOut } = useAuth();
  const toast = useUi((s) => s.toast);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  async function remove() {
    setBusy(true);
    try {
      const sb = await getSupabase();
      if (!sb) return;
      // La función usa auth.uid() en el servidor: es imposible borrar otra cuenta desde aquí.
      const { error } = await sb.rpc('delete_my_account', { p_confirmation: text.trim() });
      if (error) throw error;
      await signOut();
      toast('Tu cuenta y tus datos se han eliminado', 'success');
    } catch (e) {
      logError('account.delete', e);
      toast('No se pudo eliminar la cuenta. Inténtalo más tarde.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardTitle icon={AlertTriangle}>Zona peligrosa</CardTitle>
      <p className="text-sm text-muted">Elimina tu cuenta y todos tus eventos, tareas y preferencias. No se puede deshacer.</p>
      <Button variant="danger" className="mt-3" onClick={() => setOpen(true)}>
        <Trash2 className="size-4" aria-hidden /> Eliminar mi cuenta
      </Button>
      <Modal
        open={open}
        onClose={() => {
          setOpen(false);
          setText('');
        }}
        title="Eliminar cuenta"
        description="Exporta antes tus datos si quieres conservarlos."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button variant="danger" disabled={text.trim() !== 'ELIMINAR'} loading={busy} onClick={() => void remove()}>
              Eliminar definitivamente
            </Button>
          </>
        }
      >
        <Field label="Escribe ELIMINAR para confirmar">
          {(id) => <Input id={id} value={text} autoComplete="off" onChange={(e) => setText(e.target.value)} />}
        </Field>
      </Modal>
    </Card>
  );
}
