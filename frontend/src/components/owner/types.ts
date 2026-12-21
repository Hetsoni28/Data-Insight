export interface Overview {
  organizations: { total: number; active: number; suspended: number; new_30d: number; change: number | null }
  users: { total: number; signed_in_30d: number; new_30d: number; change: number | null }
  revenue: { mrr: number; arr: number; paying: number; collected_30d: number; change: number | null }
  ai: { requests_30d: number; organizations_30d: number; change: number | null }
  content: {
    datasets: number; datasets_30d: number; datasets_change: number | null
    reports: number; reports_30d: number; reports_change: number | null
  }
}

export interface Tenant {
  id: string
  name: string
  slug: string
  industry: string | null
  plan: string
  billing_cycle: string
  subscription_status: string
  mrr: number
  current_period_end: string | null
  is_active: boolean
  suspension_reason: string | null
  db_connection_type: string
  provisioning_status: string
  created_at: string
  users_count: number
  max_users: number
  active_users: number
  datasets_count: number
  storage_bytes: number
  storage_limit: number
  ai_requests: number
  ai_tokens_this_month: number
  ai_token_limit: number
  two_step_users: number
  last_login: string | null
}
