import { expect, test } from '@playwright/test';

test('la pantalla de inicio carga en modo local', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Buen/);
  await page.goto('/ajustes');
  await expect(page.getByText('Modo local', { exact: true }).last()).toBeVisible();
});

test('se puede crear una tarea rápida', async ({ page }) => {
  await page.goto('/tareas');
  const input = page.getByPlaceholder(/Añade una tarea/);
  await input.fill('Repasar bases de datos hoy !alta');
  await input.press('Enter');
  await expect(page.getByText('Repasar bases de datos')).toBeVisible();
});

test('el calendario muestra la semana', async ({ page }) => {
  await page.goto('/calendario');
  await expect(page.locator('.fc')).toBeVisible();
});
