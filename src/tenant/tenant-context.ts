/**
 * Tenant context keys stored in the per-request CLS (AsyncLocalStorage) store.
 * The API-key guard writes here; the DB runner reads here.
 */
export const TENANT_ID = 'tenantId';

export interface TenantContextStore {
  [TENANT_ID]?: string;
}
