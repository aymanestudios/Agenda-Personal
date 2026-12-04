import { Link } from 'react-router';
import { Skeleton } from '@/components/ui/misc';

/** Esqueleto genérico mientras se descarga una sección. */
export function PageFallback() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6 sm:px-6 lg:py-10" role="status" aria-label="Cargando sección">
      <Skeleton className="h-9 w-1/3" />
      <Skeleton className="h-14" />
      <Skeleton className="h-64" />
    </div>
  );
}

export function CalendarFallback() {
  return (
    <div className="flex h-[80dvh] flex-col gap-3 p-6" role="status" aria-label="Cargando calendario">
      <Skeleton className="h-10 w-1/3" />
      <Skeleton className="flex-1" />
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="grid min-h-[60dvh] place-items-center px-6 text-center">
      <div>
        <p className="text-5xl font-extrabold text-accent">404</p>
        <p className="mt-2 font-semibold">Esta página no existe</p>
        <Link to="/" className="mt-4 inline-block font-bold text-accent underline underline-offset-4">
          Volver al inicio
        </Link>
      </div>
    </div>
  );
}
