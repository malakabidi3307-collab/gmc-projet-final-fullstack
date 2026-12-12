import { ApiError, apiFetch } from "./api";

/** Ressource en lecture seule : l'application Web ne cree, ne modifie et ne supprime aucune donnee du catalogue. */
export interface ReadResource<T extends { id: string }> {
  list(): Promise<T[]>;
  get(id: string): Promise<T | undefined>;
}

/** Lie une ressource du front a un endpoint Express : chemin, cle d'enveloppe et conversion. */
export interface ApiBinding<T, Dto> {
  path: string; // ex. "/courses"
  itemKey: string; // ex. "course" : le detail est renvoye sous { course: ... }
  fromApi(dto: Dto): T;
}

interface Page<Dto> {
  data: Dto[];
  meta: { totalPages: number };
}

const PAGE_SIZE = 100;
const MAX_PAGES = 50;

/** Toutes les pages d'une liste Express (pageSize 100), avec des filtres optionnels. */
export async function listAll<Dto>(path: string, query: Record<string, string> = {}): Promise<Dto[]> {
  const url = (page: number) => `${path}?${new URLSearchParams({ ...query, pageSize: String(PAGE_SIZE), page: String(page) })}`;
  const first = await apiFetch<Page<Dto>>(url(1));
  const rows = [...first.data];
  for (let page = 2; page <= Math.min(first.meta.totalPages, MAX_PAGES); page += 1) {
    rows.push(...(await apiFetch<Page<Dto>>(url(page))).data);
  }
  return rows;
}

export function createResource<T extends { id: string }, Dto>(api: ApiBinding<T, Dto>): ReadResource<T> {
  return {
    async list() {
      return (await listAll<Dto>(api.path)).map(api.fromApi);
    },
    async get(id) {
      try {
        const body = await apiFetch<Record<string, Dto>>(`${api.path}/${encodeURIComponent(id)}`);
        return api.fromApi(body[api.itemKey]);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return undefined;
        throw error;
      }
    },
  };
}
