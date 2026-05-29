export interface User {
  id: string;
  email: string;
  teamName: string;
  teamId?: string;
  firstName?: string;
  lastName?: string;
  twoFAEnabled: boolean;
  twoFAMethod?: 'authenticator' | 'email';
}

export interface Campaign {
  id: string;
  team_id: string;
  name: string;
  description?: string;
  csv_file_url: string;
  csv_row_count: number;
  status: 'pending' | 'processing' | 'complete' | 'error';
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
}

// Alias for the new vocabulary. Same shape as Campaign; the rename is UI-only for now.
export type Lookup = Campaign;

export interface Company {
  id: string;
  name: string;
  url?: string | null;
  domain?: string | null;
  segment?: string | null;
  industry?: string | null;
  metadata?: any;
  contact_count?: number;
  matched_from_internal?: boolean;
  requested_role?: string | null;
  contacts?: Contact[];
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

export interface Integration {
  serviceName: string;
  isConnected: boolean;
  isActive: boolean;
  rateLimitRemaining?: number;
  rateLimitReset?: string;
  lastUsed?: string;
  creditsUsed?: number | null;
  creditsRemaining?: number | null;
  creditsLimit?: number | null;
  planName?: string | null;
  usageRefreshedAt?: string | null;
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
