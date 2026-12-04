import { expect, test, type Page } from '@playwright/test';

// Flujos principales en Modo local (sin Supabase). Cada test empieza con almacenamiento limpio.

const todayKey = (page: Page) => page.evaluate(() => new Date().toLocaleDateString('sv-SE'));

async function openCreate(page: Page, what: 'Nueva tarea' | 'Nuevo evento') {
  await page.getByRole('button', { name: 'Crear', exact: true }).click();
  // Se busca dentro del menú del botón flotante: Inicio tiene accesos rápidos con el mismo nombre.
  await page.getByRole('group', { name: 'Creación rápida' }).getByRole('button', { name: what }).click();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test('crear, editar y eliminar un evento', async ({ page }) => {
  const day = await todayKey(page);
  await openCreate(page, 'Nuevo evento');
  const dialog = page.getByRole('dialog', { name: 'Nuevo evento' });
  await dialog.getByLabel('Título').fill('Estudiar bases de datos');
  await dialog.getByLabel('Inicio', { exact: true }).fill(day);
  await dialog.getByLabel('Hora').first().fill('10:00');
  await dialog.getByLabel('Hora').nth(1).fill('12:00');
  await dialog.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Evento creado')).toBeVisible();

  await page.goto(`/calendario?date=${day}`);
  await page.getByRole('tab', { name: 'Agenda' }).click();
  await page.getByText('Estudiar bases de datos').click();
  const edit = page.getByRole('dialog', { name: 'Editar evento' });
  await edit.getByLabel('Título').fill('Estudiar SQL');
  await edit.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Evento actualizado')).toBeVisible();
  await expect(page.getByText('Estudiar SQL')).toBeVisible();

  await page.getByText('Estudiar SQL').click();
  const del = page.getByRole('dialog', { name: 'Editar evento' });
  await del.getByRole('button', { name: 'Eliminar' }).click();
  await del.getByRole('button', { name: /Pulsa otra vez/ }).click();
  await expect(page.getByText('Evento eliminado')).toBeVisible();
  await expect(page.locator('.fc').getByText('Estudiar SQL')).toHaveCount(0);
});

test('tarea recurrente: completar y desmarcar no duplica (regresión)', async ({ page }) => {
  const day = await todayKey(page);
  await openCreate(page, 'Nueva tarea');
  const dialog = page.getByRole('dialog', { name: 'Nueva tarea' });
  await dialog.getByLabel('Título').fill('Gimnasio');
  await dialog.getByLabel('Entrega').fill(day);
  await dialog.getByLabel('Repetición').selectOption('daily');
  await dialog.getByRole('button', { name: 'Guardar', exact: true }).click();

  await page.goto('/tareas');
  const upcoming = async () => {
    await page.getByRole('tab', { name: /Próximas/ }).click();
    return page.getByRole('checkbox', { name: 'Completar Gimnasio' });
  };

  // Completar → se crea UNA repetición para mañana.
  await page.getByRole('tab', { name: /Hoy/ }).click();
  await page.getByRole('checkbox', { name: 'Completar Gimnasio' }).first().click();
  await expect(await upcoming()).toHaveCount(1);

  // Desmarcar → la repetición intacta se retira.
  await page.getByRole('tab', { name: /Completadas/ }).click();
  await page.getByRole('checkbox', { name: 'Completar Gimnasio' }).first().click();
  await expect(await upcoming()).toHaveCount(0);

  // Completar otra vez → sigue habiendo solo una. Y tras recargar, también.
  await page.getByRole('tab', { name: /Hoy/ }).click();
  await page.getByRole('checkbox', { name: 'Completar Gimnasio' }).first().click();
  await expect(await upcoming()).toHaveCount(1);
  await page.reload();
  await expect(await upcoming()).toHaveCount(1);
});

test('crear y modificar subtareas', async ({ page }) => {
  await openCreate(page, 'Nueva tarea');
  const dialog = page.getByRole('dialog', { name: 'Nueva tarea' });
  await dialog.getByLabel('Título').fill('Preparar examen');
  await dialog.getByLabel('Nueva subtarea').fill('Tema 1');
  await dialog.getByLabel('Nueva subtarea').press('Enter');
  await dialog.getByLabel('Nueva subtarea').fill('Tema 2');
  await dialog.getByLabel('Nueva subtarea').press('Enter');
  await dialog.getByRole('button', { name: 'Guardar', exact: true }).click();
  // Esperar a que el guardado termine antes de navegar (en escritorio goto lo cortaba).
  await expect(dialog).toBeHidden();

  await page.goto('/tareas');
  await page.getByRole('tab', { name: /Sin fecha/ }).click();
  await page.getByText('Preparar examen').click();
  const edit = page.getByRole('dialog', { name: 'Editar tarea' });
  await edit.getByRole('checkbox', { name: 'Completar Tema 1' }).click();
  await edit.getByRole('button', { name: 'Quitar Tema 2' }).click();
  await edit.getByRole('button', { name: 'Guardar', exact: true }).click();

  await page.reload();
  await page.getByRole('tab', { name: /Sin fecha/ }).click();
  await page.getByText('Preparar examen').click();
  const again = page.getByRole('dialog', { name: 'Editar tarea' });
  await expect(again.getByRole('checkbox', { name: 'Completar Tema 1' })).toHaveAttribute('aria-checked', 'true');
  await expect(again.getByText('Tema 2')).toHaveCount(0);
});

test('cambiar de semana en el calendario', async ({ page }) => {
  await page.goto('/calendario');
  const title = page.getByRole('heading', { level: 1 });
  const before = await title.textContent();
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(title).not.toHaveText(before ?? '');
  await page.getByRole('button', { name: 'Hoy', exact: true }).click();
  await expect(title).toHaveText(before ?? '');
});

test('cambiar de zona horaria y de tema persiste al reabrir', async ({ page }) => {
  await page.goto('/ajustes');
  await page.getByLabel('Zona horaria').selectOption('America/New_York');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Preferencias guardadas')).toBeVisible();
  await page.getByRole('button', { name: 'Oscuro', exact: true }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);

  await page.reload();
  await expect(page.getByLabel('Zona horaria')).toHaveValue('America/New_York');
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('button', { name: 'Claro', exact: true }).click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
});

test('el botón flotante no tapa contenido ni el teclado', async ({ page, isMobile }) => {
  await page.goto('/tareas');
  const fab = page.getByRole('button', { name: 'Crear', exact: true });
  await expect(fab).toBeVisible();
  // Con un campo de texto enfocado (teclado virtual en móvil) se oculta.
  await page.getByLabel('Añadir tarea rápida').focus();
  await expect(fab).toHaveCount(0);
  await page.getByLabel('Añadir tarea rápida').blur();
  await expect(fab).toBeVisible();
  // Con un diálogo abierto se oculta.
  await fab.click();
  await page.getByRole('group', { name: 'Creación rápida' }).getByRole('button', { name: 'Nueva tarea' }).click();
  await expect(page.getByRole('button', { name: 'Crear', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  if (isMobile) {
    // En el calendario móvil se sustituye por el botón «Nuevo» de la cabecera.
    await page.goto('/calendario');
    await expect(page.getByRole('button', { name: 'Crear', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Nuevo evento' })).toBeVisible();
  }
});

test('asistente en Modo local: explica que necesita cuenta y no simula respuestas', async ({ page }) => {
  await page.goto('/asistente');
  await expect(page.getByRole('heading', { name: /Kairos/ })).toBeVisible();
  await expect(page.getByText('Necesita una cuenta')).toBeVisible();
  await expect(page.getByLabel('Escribe a Kairos')).toBeDisabled();
  // Sin botón flotante encima del campo de texto.
  await expect(page.getByRole('button', { name: 'Crear', exact: true })).toHaveCount(0);
});
