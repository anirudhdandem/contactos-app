export interface User {
  id: string;
  email: string;
  teamName: string;
  teamId?: string;
  firstName?: string;
  lastName?: string;
  twoFAEnabled: boolean;
  twoFAMethod?: 'authenticator' | 'email';
  role: 'admin' | 'user';
}

export interface Campaign {
  id: string;
  team_id: string;
  name: string;
  description?: string;
  csv_file_url: string;
  csv_row_count: number;
  status: 'pending' | 'processing' | 'complete' | 'error' | 'cancelled';
  processing_mode: 'bulk' | 'custom';
  phone_numbers_enabled: boolean;
  created_at: string;
  updated_at: string;
  completed_at?: string;
  roleSelections?: Array<{ role: string; requested_count: number; assigned_count: number }>;
  sourceBreakdown?: Record<string, number>;
  matchSummary?: {
    total_companies: number;
    matched_at_creation: number;
    with_contacts_now: number;
  };
  creator_name?: string;
  creator_email?: string;
}

// Alias for the new vocabulary. Same shape as Campaign; the rename is UI-only for now.
export type Lookup = Campaign;

export interface Company {
  id: string;
  name: string;
  url?: string | null;
  domain?: string | null;
  domain_source?: string | null;
  segment?: string | null;
  industry?: string | null;
  metadata?: any;
  contact_count?: number;
  matched_from_internal?: boolean;
  requested_role?: string | null;
  internal_count?: number;
  external_count?: number;
  last_verified_at?: string | null;
  roles?: string[];
  contacts?: Contact[];
  /**
   * Titles the waterfall observed at this company while searching for the
   * requested role. Populated by the backend when no contact matched, so the
   * UI can offer "other roles available" chips.
   */
  discovered_titles?: string[] | null;
  /**
   * Most recent lookup that included this company. Used by the company
   * detail page when the user clicks an available-role chip — the
   * /lookups/:id/companies/:companyId/enrich endpoint is lookup-scoped.
   */
  enrichable_via_lookup_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Contact {
  id: string;
  company_id: string;
  name?: string | null;
  title?: string | null;
  email?: string | null;
  phone?: string | null;
  linkedin_url?: string | null;
  source_api: string;
  confidence_score?: number | null;
  enrichment_data?: any;
  added_by_team_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Lead {
  id: string;
  campaign_id: string;
  campaign_name?: string;
  company_name: string;
  company_url?: string;
  segment?: string;
  contact_name?: string;
  contact_title?: string;
  email?: string;
  phone?: string;
  linkedin_url?: string;
  source_api: string;
  confidence_score?: number;
  assigned_to_role?: string;
  assigned_to_member_id?: string;
  created_at: string;
  enrichment_data?: any;
}

export interface TeamMember {
  id: string;
  team_id: string;
  name: string;
  role: string;
  email?: string;
  created_at: string;
}

// One stored API key slot for a provider. A team can have several of these per
// service (e.g. two Apollo accounts) and the backend rotates between them.
export interface CredentialSlot {
  id: string;
  serviceName: string;
  accountEmail: string;
  isActive: boolean;
  priority: number;
  exhaustedAt: string | null;
  rateLimitRemaining?: number | null;
  rateLimitReset?: string | null;
  lastUsed?: string | null;
  creditsUsed?: number | null;
  creditsRemaining?: number | null;
  creditsLimit?: number | null;
  planName?: string | null;
  usageRefreshedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

// One service "card" — the provider plus all the keys the team has added for it.
export interface ServiceIntegration {
  serviceName: string;
  keys: CredentialSlot[];
}

export interface CampaignProgress {
  campaignId: string;
  campaignStatus: string;
  jobId: string;
  status: 'pending' | 'queued' | 'processing' | 'complete' | 'failed';
  total: number;
  processed: number;
  failed: number;
  percentage: number;
  startedAt?: string;
  completedAt?: string;
  errorMessage?: string;
}
