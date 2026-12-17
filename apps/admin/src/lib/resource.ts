import { ApiError, apiFetch } from "./api";

export interface Resource<T extends { id: string }> {
  list(): Promise<T[]>;
  get(id: string): Promise<T | undefined>;
  create(input: Omit<T, "id">): Promise<T>;
  update(id: string, patch: Partial<T>): Promise<T>;
  remove(id: string): Promise<void>;
}

/** Lie une ressource du front a un endpoint Express : chemin, cle d'enveloppe et conversions. */
export interface ApiBinding<T, Dto> {
  path: string; // ex. "/courses"
  itemKey: string; // ex. "course" : le detail est renvoye sous { course: ... }
  fromApi(dto: Dto): T;
  toCreate(input: Omit<T, "id">): unknown;
  toUpdate(patch: Partial<T>): unknown;
}

interface Page<Dto> {
  data: Dto[];
  meta: { totalPages: number };
}

const PAGE_SIZE = 100;
const MAX_PAGES = 50;

async function listAll<Dto>(path: string): Promise<Dto[]> {
  const url = (page: number) => `${path}?pageSize=${PAGE_SIZE}&page=${page}`;
  const first = await apiFetch<Page<Dto>>(url(1));
  const rows = [...first.data];
  for (let page = 2; page <= Math.min(first.meta.totalPages, MAX_PAGES); page += 1) {
    rows.push(...(await apiFetch<Page<Dto>>(url(page))).data);
  }
  return rows;
}

function apiResource<T extends { id: string }, Dto>(api: ApiBinding<T, Dto>): Resource<T> {
  const one = (body: Record<string, Dto>) => api.fromApi(body[api.itemKey]);
  const json = (method: string, body?: unknown) => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
  const url = (id: string) => `${api.path}/${encodeURIComponent(id)}`;
  return {
    async list() {
      return (await listAll<Dto>(api.path)).map(api.fromApi);
    },
    async get(id) {
      try {
        return one(await apiFetch<Record<string, Dto>>(url(id)));
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return undefined;
        throw error;
      }
    },
    async create(input) {
      return one(await apiFetch<Record<string, Dto>>(api.path, json("POST", api.toCreate(input))));
    },
    async update(id, patch) {
      return one(await apiFetch<Record<string, Dto>>(url(id), json("PATCH", api.toUpdate(patch))));
    },
    async remove(id) {
      await apiFetch<void>(url(id), json("DELETE"));
    },
  };
}

/** Toute ressource passe par l'API reelle (PostgreSQL) : plus aucune donnee de demonstration. */
export function createResource<T extends { id: string }, Dto>(api: ApiBinding<T, Dto>): Resource<T>;
/** @deprecated Ancienne signature : les deux premiers arguments sont ignores. */
export function createResource<T extends { id: string }, Dto>(path: string, seed: readonly T[], api: ApiBinding<T, Dto>): Resource<T>;
export function createResource<T extends { id: string }, Dto>(...args: [ApiBinding<T, Dto>] | [string, readonly T[], ApiBinding<T, Dto>]): Resource<T> {
  const api = args.length === 1 ? args[0] : args[2];
  if (!api) throw new Error("Une ressource doit etre liee a l'API.");
  return apiResource(api);
}
