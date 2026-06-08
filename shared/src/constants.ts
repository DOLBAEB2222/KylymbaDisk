export const USER_ROLES = ['admin', 'user'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const FILE_KINDS = [
  'image',
  'video',
  'audio',
  'document',
  'archive',
  'code',
  'text',
  'other',
] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export const SHARE_EXPIRY_OPTIONS = ['1h', '24h', '7d', '30d', 'never'] as const;
export type ShareExpiry = (typeof SHARE_EXPIRY_OPTIONS)[number];

export interface PaginationParams {
  page?: number;
  pageSize?: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface DiskUsage {
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  availableBytes: number;
  source: 'statfs' | 'agent' | 'mixed';
  checkedAt: string;
  mountPoints?: Array<{ mount: string; fstype: string; total: number; used: number; free: number }>;
}

export interface ApiError {
  error: string;
  message: string;
  details?: unknown;
  requestId?: string;
}

export const MAX_NAME_LENGTH = 255;
export const MAX_DESCRIPTION_LENGTH = 2000;
export const MAX_TAG_LENGTH = 32;
