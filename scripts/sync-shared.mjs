// Copia /shared a supabase/functions/_shared/core para que las Edge Functions (Deno) usen
// EXACTAMENTE la misma lógica que la app. Se ejecuta antes de desplegar (npm run fn:deploy).
import { cpSync, rmSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, 'supabase/functions/_shared/core');
if (existsSync(target)) rmSync(target, { recursive: true });
cpSync(join(root, 'shared'), target, {
  recursive: true,
  filter: (src) => !src.endsWith('.test.ts') && !src.includes('mockProvider') && !src.includes('memoryRepository'),
});
console.log('shared/ → supabase/functions/_shared/core');
