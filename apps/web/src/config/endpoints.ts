/**
 * Resolves backend API URLs against VITE_API_BASE_URL in cross-origin
 * deployments (e.g. Vercel frontend -> VPS Caddy API) while defaulting to
 * same-origin `/api/v1` during local Vite dev proxying.
 */
export function resolveApiUrl(path: string): string {
  const envBase = (
    import.meta as unknown as { env?: Record<string, string | undefined> }
  ).env?.['VITE_API_BASE_URL'];
  const base = (envBase?.trim() || '/api/v1').replace(/\/+$/, '');
  if (!path) return base;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}
