import { getCsrfToken } from '../lib/utils';
import type {
  AppSettings,
  ActivityEntry,
  DiskUsage,
  FileEntry,
  Folder,
  HeatmapData,
  SearchResult,
  TopFile,
  User,
} from '@kylymba/shared';

export interface ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  /** Full response body (for endpoints that surface structured data on
   *  non-2xx status codes, e.g. TOTP_REQUIRED which carries challengeId
   *  and expiresAt at the top level rather than inside `details`). */
  data?: unknown;
}

const API_BASE = import.meta.env.VITE_API_URL ?? '/api';

function makeError(resp: Response, body: any): ApiError {
  const err = new Error(body?.message ?? `HTTP ${resp.status}`) as ApiError;
  err.status = resp.status;
  err.code = body?.error ?? 'ERROR';
  err.details = body?.details;
  err.data = body;
  return err;
}

async function request<T = any>(
  method: string,
  path: string,
  body?: BodyInit | null,
  extraHeaders?: Record<string, string>,
  signal?: AbortSignal,
): Promise<T> {
  const headers: Record<string, string> = { ...(extraHeaders ?? {}) };
  if (!(body instanceof FormData) && body && method !== 'GET') {
    headers['Content-Type'] = 'application/json';
  }
  if (method !== 'GET' && method !== 'OPTIONS') {
    const csrf = getCsrfToken();
    if (csrf) headers['x-csrf-token'] = csrf;
  }
  const resp = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    credentials: 'include',
    body: body ?? null,
    signal,
  });
  const contentType = resp.headers.get('content-type') ?? '';
  let data: any = null;
  if (contentType.includes('application/json')) {
    data = await resp.json().catch(() => null);
  } else {
    data = await resp.text().catch(() => null);
  }
  if (!resp.ok) {
    throw makeError(resp, data);
  }
  return data as T;
}

export const api = {
  get: <T = any>(path: string, signal?: AbortSignal, extraHeaders?: Record<string, string>) => request<T>('GET', path, undefined, extraHeaders, signal),
  post: <T = any>(path: string, body?: any) => request<T>('POST', path, body instanceof FormData ? body : JSON.stringify(body ?? {})),
  put: <T = any>(path: string, body?: any) => request<T>('PUT', path, body instanceof FormData ? body : JSON.stringify(body ?? {})),
  patch: <T = any>(path: string, body?: any) => request<T>('PATCH', path, JSON.stringify(body ?? {})),
  delete: <T = any>(path: string) => request<T>('DELETE', path),
};

// ---- Auth ----
function withCsrf<T extends Record<string, unknown>>(body: T): T & { csrfToken: string } {
  return { ...body, csrfToken: getCsrfToken() };
}

export const auth = {
  login: (username: string, password: string) =>
    api.post<{ user: User }>('/auth/login', withCsrf({ username, password })),
  loginTotp: (challengeId: string, totpCode: string) =>
    api.post<{ user: User }>('/auth/login/totp', withCsrf({ challengeId, totpCode })),
  logout: () => api.post<{ ok: true }>('/auth/logout'),
  me: () => api.get<{ user: User }>('/auth/me'),
  changePassword: (currentPassword: string, newPassword: string) =>
    api.post<{ ok: true }>('/auth/change-password', { currentPassword, newPassword }),
  listSessions: () => api.get<{ sessions: any[] }>('/auth/sessions'),
  revokeSession: (id: string) => api.delete<{ ok: true }>(`/auth/sessions/${id}`),
  setup2fa: () => api.post<{ secret: string; otpauth: string; qrDataUrl: string }>('/auth/2fa/setup'),
  enable2fa: (secret: string, code: string) => api.post<{ enabled: true }>('/auth/2fa/enable', { secret, code }),
  disable2fa: (code: string) => api.post<{ enabled: false }>('/auth/2fa/disable', { code }),
};

// ---- Folders ----
export const folders = {
  list: (parentId: string | null = null, includeTrashed = false) =>
    api.get<Folder[]>(`/folders?parentId=${parentId ?? ''}&includeTrashed=${includeTrashed}`),
  get: (id: string) => api.get<Folder>(`/folders/${id}`),
  create: (input: { name: string; parentId?: string | null; color?: string; icon?: string }) =>
    api.post<Folder>('/folders', input),
  rename: (id: string, name: string) => api.patch<Folder>(`/folders/${id}`, { name }),
  move: (id: string, targetParentId: string | null) => api.patch<Folder>(`/folders/${id}`, { targetParentId }),
  trash: (id: string) => api.delete<{ ok: true; count: number }>(`/folders/${id}`),
  tree: () => api.get<{ id: string; name: string; parentId: string | null; path: string; color: string; icon: string }[]>('/folders/tree'),
};

// ---- Files ----
export interface ListFilesParams {
  folderId?: string | null;
  trashed?: boolean;
  kind?: string;
  starred?: boolean;
  search?: string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export const files = {
  list: (params: ListFilesParams = {}) => {
    const search = new URLSearchParams();
    if (params.folderId !== undefined) {
      if (params.folderId === null) search.set('folderId', 'null');
      else search.set('folderId', params.folderId);
    }
    if (params.trashed) search.set('trashed', 'true');
    if (params.kind) search.set('kind', params.kind);
    if (params.starred !== undefined) search.set('starred', String(params.starred));
    if (params.search) search.set('search', params.search);
    if (params.sortBy) search.set('sortBy', params.sortBy);
    if (params.sortDir) search.set('sortDir', params.sortDir);
    if (params.page) search.set('page', String(params.page));
    if (params.pageSize) search.set('pageSize', String(params.pageSize));
    const qs = search.toString();
    return api.get<{ items: FileEntry[]; total: number; page: number; pageSize: number }>(`/files${qs ? `?${qs}` : ''}`);
  },
  get: (id: string) => api.get<FileEntry>(`/files/${id}`),
  rename: (id: string, name: string) => api.patch<FileEntry>(`/files/${id}`, { name }),
  move: (id: string, targetFolderId: string | null) => api.patch<FileEntry>(`/files/${id}`, { targetFolderId }),
  setDescription: (id: string, description: string) => api.patch<FileEntry>(`/files/${id}`, { description }),
  star: (id: string) => api.post<{ isStarred: boolean }>(`/files/${id}/star`),
  trash: (id: string) => api.delete<{ ok: true }>(`/files/${id}`),
  permanentDelete: (id: string) => api.delete<{ ok: true }>(`/files/${id}?permanent=true`),
  restore: (id: string) => api.post<FileEntry>(`/files/${id}/restore`),
  bulkTrash: (ids: string[]) => api.post<{ ok: true; count: number }>('/files/bulk/trash', { ids }),
  bulkStar: (ids: string[], starred: boolean) => api.post<{ ok: true }>('/files/bulk/star', { ids, starred }),
  emptyTrash: () => api.post<{ purged: number }>('/trash/empty'),
  stats: () => api.get<{ totalFiles: number; totalSize: number; byKind: { kind: string; count: number; size: number }[] }>('/files/stats'),
  top: (sort: 'downloads' | 'views' = 'downloads', limit = 10) =>
    api.get<TopFile[]>(`/files/top?sort=${sort}&limit=${limit}`),
  duplicates: () => api.get<{ hash: string; size: number; count: number; ids: string[]; names: string[] }[]>('/files/duplicates'),
  downloadUrl: (id: string) => `${API_BASE}/files/${id}/download`,
  rawUrl: (id: string) => `${API_BASE}/files/${id}/raw`,
  thumbnailUrl: (id: string) => `${API_BASE}/files/${id}/thumbnail`,
  posterUrl: (id: string) => `${API_BASE}/files/${id}/poster`,
  hlsUrl: (id: string) => `${API_BASE}/files/${id}/hls.m3u8`,
};

// ---- Disk / stats ----
export const disk = {
  usage: () => api.get<DiskUsage>('/disk'),
  stats: () => files.stats(),
  topFiles: () => files.top('downloads', 10),
  activity: (limit = 50) => api.get<ActivityEntry[]>(`/activity?limit=${limit}`),
  heatmap: (days = 30) => api.get<HeatmapData>(`/activity/heatmap?days=${days}`),
};

// ---- Search ----
export const search = {
  query: (q: string, opts?: { kind?: string[]; minSize?: number; maxSize?: number; starred?: boolean; limit?: number }) => {
    const params = new URLSearchParams({ q });
    if (opts?.kind) opts.kind.forEach(k => params.append('kind', k));
    if (opts?.minSize) params.set('minSize', String(opts.minSize));
    if (opts?.maxSize) params.set('maxSize', String(opts.maxSize));
    if (opts?.starred) params.set('starred', 'true');
    if (opts?.limit) params.set('limit', String(opts.limit));
    return api.get<SearchResult>(`/search?${params.toString()}`);
  },
};

// ---- Settings ----
export const settings = {
  public: () => api.get<Partial<AppSettings>>('/settings/public'),
};

// ---- Health ----
export const health = {
  check: () => api.get<{ ok: boolean; siteName: string; version: string; maintenance: boolean }>('/health'),
  csrf: () => api.get<{ token: string }>('/csrf'),
};

// ---- Admin ----
export const admin = {
  listUsers: () => api.get<any[]>('/admin/users'),
  createUser: (input: { username: string; password: string; displayName?: string; role?: 'admin' | 'user' }) =>
    api.post<User>('/admin/users', input),
  updateUser: (id: string, patch: any) => api.patch<User>(`/admin/users/${id}`, patch),
  deleteUser: (id: string) => api.delete<{ ok: true }>(`/admin/users/${id}`),
  getSettings: () => api.get<AppSettings>('/admin/settings'),
  updateSettings: (patch: Partial<AppSettings>) => api.patch<AppSettings>('/admin/settings', patch),
  loginAttempts: (limit = 100) => api.get<any[]>(`/admin/login-attempts?limit=${limit}`),
};

// ---- Upload (chunked) ----
export interface UploadInitInput {
  filename: string;
  size: number;
  mimeType?: string;
  folderId?: string | null;
  description?: string;
}

export async function initUpload(input: UploadInitInput) {
  return api.post<{ uploadId: string; chunkSize: number }>('/upload/init', input);
}

export async function uploadChunk(uploadId: string, index: number, chunk: Blob): Promise<{ received: number; total: number }> {
  return request('PUT', `/upload/${uploadId}/chunk/${index}`, chunk, { 'Content-Type': 'application/octet-stream' });
}

export async function finalizeUpload(uploadId: string) {
  return api.post<{ file: FileEntry; deduplicated: boolean }>(`/upload/${uploadId}/finalize`, {});
}

export async function cancelUpload(uploadId: string) {
  return api.delete<{ ok: true }>(`/upload/${uploadId}`);
}

// ---- Preview ----
export const preview = {
  archive: (id: string) => api.get<{ file: { id: string; name: string; size: number }; listing: any }>(`/files/${id}/archive`),
  extractArchive: (id: string, path: string) => `${API_BASE}/files/${id}/archive/extract?path=${encodeURIComponent(path)}`,
  text: (id: string, opts?: { offset?: number; maxBytes?: number }) => {
    const params = new URLSearchParams();
    if (opts?.offset) params.set('offset', String(opts.offset));
    if (opts?.maxBytes) params.set('maxBytes', String(opts.maxBytes));
    return api.get<{ content: string; totalSize: number; offset: number; truncated: boolean; lines: number; bytesRead: number }>(`/files/${id}/text?${params.toString()}`);
  },
  base64: (id: string, maxBytes = 65536) => api.get<{ data: string; size: number; truncated: boolean }>(`/files/${id}/base64?maxBytes=${maxBytes}`),
};
