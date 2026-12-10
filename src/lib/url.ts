/** Chemin de base de l'appli ('' à la racine d'un domaine, '/studio-hq' sur GitHub Pages) */
export const BASE = import.meta.env.BASE_URL.replace(/\/$/, '')

/** URL absolue d'une page de l'appli, ex. appUrl('/badge?t=…') */
export const appUrl = (path = '/') => `${location.origin}${BASE}${path}`
