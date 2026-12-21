export interface Person {
  id: string; email: string; full_name: string | null; role: string; is_owner: boolean; tenant_id: string | null
  tenant_name: string | null; is_active: boolean; mfa_enabled: boolean; last_active_at: string | null; created_at: string
}
