'use client';

import Link from 'next/link';
import { Building2, TrendingUp, TrendingDown, CheckCircle, Clock, Database, AlertCircle, Users, Activity, BarChart2 } from 'lucide-react';
import { Card, CardHeader } from '@/components/common/Card';
import { Button } from '@/components/common/Button';
import { FullPageSpinner } from '@/components/common/Spinner';
import { useFetch } from '@/hooks/useFetch';
import type { Campaign } from '@/types';

interface StatsResponse {
  stats: {
    total_companies: number;
    total_contacts: number;
    contacts_added_this_month: number;
    internal_contacts_count: number;
    external_contacts_count: number;
    fresh_contacts: number;
    stale_contacts: number;
    active_lookups: number;
    completed_lookups: number;
    internal_match_rate: number;
    api_calls_saved: number;
    estimated_cost_savings: number;
    average_fulfillment_rate: number;
    duplicate_rate: number;
    top_roles: Array<{ role: string; count: number }>;
    top_companies: Array<{ name: string; count: number }>;
  };
}

interface LookupsResponse {
  campaigns: Campaign[];
}

export default function DashboardPage() {
  const statsQ = useFetch<StatsResponse>('/companies/stats');
  const lookupsQ = useFetch<LookupsResponse>('/lookups');

  if (statsQ.loading && lookupsQ.loading) return <FullPageSpinner />;

  const stats = statsQ.data?.stats;
  const recent = (lookupsQ.data?.campaigns || []).slice(0, 5);

  const internalPct = stats?.total_contacts 
    ? Math.round((stats.internal_contacts_count / stats.total_contacts) * 100) 
    : 0;
  
  const freshPct = stats?.total_contacts
    ? Math.round((stats.fresh_contacts / stats.total_contacts) * 100)
    : 0;

  return (
    <div className="space-y-6 pb-12 w-full">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold text-gray-900">Dashboard</h1>
          <p className="text-base text-gray-500 mt-2">
            Overview of your lead enrichment system&apos;s health, value, and activity.
          </p>
        </div>
        <Link href="/lookups/new">
          <Button size="lg">New lookup</Button>
        </Link>
      </div>

      {/* Section 1: Executive KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <StatCard 
          title="Total Companies" 
          value={stats?.total_companies?.toLocaleString() ?? '0'} 
          icon={<Building2 className="w-5 h-5 text-brand-600" />} 
          color="brand"
        />
        <StatCard 
          title="Total Contacts" 
          value={stats?.total_contacts?.toLocaleString() ?? '0'} 
          icon={<Users className="w-5 h-5 text-brand-600" />} 
          color="brand"
        />
        <StatCard 
          title="Internal Match Rate" 
          value={`${stats?.internal_match_rate ?? 0}%`} 
          icon={<CheckCircle className="w-5 h-5 text-emerald-600" />} 
          color="emerald"
          trend={{ value: '8%', label: 'this month', direction: 'up', isGood: true }}
        />
        <StatCard 
          title="Added This Month" 
          value={`+${stats?.contacts_added_this_month?.toLocaleString() ?? '0'}`} 
          icon={<TrendingUp className="w-5 h-5 text-brand-600" />} 
          color="brand"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Section 2: Value & Savings */}
        <Card padding="md" className="lg:col-span-2">
          <h2 className="text-lg font-semibold text-gray-900 mb-6 flex items-center gap-2">
            <Database className="w-5 h-5 text-gray-400" /> Value & Savings
          </h2>
          <div className="flex flex-col sm:flex-row items-center gap-8 justify-around">
            <div className="flex items-center gap-6">
              <div 
                className="w-32 h-32 rounded-full flex items-center justify-center shadow-inner"
                style={{
                  background: `conic-gradient(#10b981 ${internalPct}%, #e5e7eb ${internalPct}%)`
                }}
              >
                <div className="w-24 h-24 bg-white rounded-full flex flex-col items-center justify-center shadow-sm">
                  <span className="font-bold text-2xl text-emerald-600">{internalPct}%</span>
                  <span className="text-xs font-medium text-emerald-600/80">Internal</span>
                </div>
              </div>
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-emerald-500" />
                  <span className="text-sm text-gray-600">Internal: <strong className="text-gray-900">{stats?.internal_contacts_count?.toLocaleString()}</strong></span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-gray-200" />
                  <span className="text-sm text-gray-600">External: <strong className="text-gray-900">{stats?.external_contacts_count?.toLocaleString()}</strong></span>
                </div>
              </div>
            </div>
            
            <div className="hidden sm:block w-px h-24 bg-gray-100" />

            <div className="flex flex-col gap-6 w-full sm:w-auto justify-center">
              <div>
                <p className="text-sm font-medium text-gray-500">API Calls Saved</p>
                <p className="text-3xl font-bold text-emerald-600 mt-1">{stats?.api_calls_saved?.toLocaleString() ?? 0}</p>
              </div>
            </div>
          </div>
        </Card>

        {/* Section 3: Lookup Activity */}
        <Card padding="md">
          <h2 className="text-lg font-semibold text-gray-900 mb-6 flex items-center gap-2">
            <Activity className="w-5 h-5 text-gray-400" /> Lookup Activity
          </h2>
          <div className="space-y-6">
            <div className="flex items-center justify-between p-4 bg-blue-50/50 rounded-xl border border-blue-100/50">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-blue-100 text-blue-600 rounded-lg"><Clock className="w-5 h-5" /></div>
                <span className="font-medium text-gray-700">Active Lookups</span>
              </div>
              <span className="text-2xl font-bold text-blue-600">{stats?.active_lookups ?? 0}</span>
            </div>
            <div className="flex items-center justify-between p-4 bg-emerald-50/50 rounded-xl border border-emerald-100/50">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-100 text-emerald-600 rounded-lg"><CheckCircle className="w-5 h-5" /></div>
                <span className="font-medium text-gray-700">Completed Lookups</span>
              </div>
              <span className="text-2xl font-bold text-emerald-600">{stats?.completed_lookups ?? 0}</span>
            </div>
            <div className="flex items-center justify-between p-4 bg-gray-50 rounded-xl border border-gray-100">
              <div>
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-gray-200 text-gray-600 rounded-lg"><TrendingUp className="w-5 h-5" /></div>
                  <span className="font-medium text-gray-700">Fulfillment Rate</span>
                </div>
                <div className="mt-2 text-xs font-medium text-red-600 flex items-center gap-1">
                  <TrendingDown className="w-3 h-3" /> 7% this week
                </div>
              </div>
              <span className="text-2xl font-bold text-gray-900">{stats?.average_fulfillment_rate ?? 0}%</span>
            </div>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Section 4: Recent Lookups Table */}
        <Card padding="md" className="lg:col-span-2 overflow-hidden">
          <CardHeader
            title="Recent Lookups"
            action={
              <Link href="/lookups" className="text-sm font-medium text-brand-600 hover:text-brand-700">
                View all
              </Link>
            }
          />
          <div className="overflow-x-auto -mx-6 mt-4">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50/50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Lookup</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">Companies</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">Requested</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">Found</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {recent.length > 0 ? recent.map((c) => {
                  const requested = c.roleSelections?.reduce((acc, rs) => acc + (rs.requested_count || 0), 0) || 0;
                  const found = c.roleSelections?.reduce((acc, rs) => acc + (rs.assigned_count || 0), 0) || 0;
                  
                  let statusStyle = 'bg-gray-100 text-gray-700'; // Default Neutral/Queued
                  if (c.status === 'complete') statusStyle = 'bg-emerald-100 text-emerald-700';
                  else if (c.status === 'processing') statusStyle = 'bg-blue-100 text-blue-700';
                  else if (c.status === 'error') statusStyle = 'bg-red-100 text-red-700';
                  else if (c.status === 'cancelled') statusStyle = 'bg-amber-100 text-amber-700';

                  return (
                    <tr key={c.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-6 py-4">
                        <Link href={`/lookups/${c.id}`} className="text-sm font-medium text-gray-900 hover:text-brand-600">
                          {c.name}
                        </Link>
                      </td>
                      <td className="px-6 py-4">
                        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${statusStyle}`}>
                          {c.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right text-sm text-gray-600">{c.csv_row_count}</td>
                      <td className="px-6 py-4 text-right text-sm text-gray-600">{requested}</td>
                      <td className="px-6 py-4 text-right text-sm font-medium text-gray-900">{found}</td>
                    </tr>
                  )
                }) : (
                  <tr>
                    <td colSpan={5} className="px-6 py-8 text-center text-sm text-gray-500">
                      No recent lookups found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Section 5: Database Health */}
        <Card padding="md">
          <h2 className="text-lg font-semibold text-gray-900 mb-6 flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-gray-400" /> Database Health
          </h2>
          <div className="space-y-6">
            <div>
              <div className="flex justify-between items-end mb-2">
                <div>
                  <p className="text-sm font-medium text-gray-700">Fresh Contacts</p>
                  <p className="text-xs text-gray-500">Verified within 90 days</p>
                </div>
                <div className="text-right">
                  <span className="text-lg font-semibold text-emerald-600">{stats?.fresh_contacts?.toLocaleString() ?? 0}</span>
                </div>
              </div>
              <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${freshPct}%` }} />
              </div>
            </div>

            <div>
              <div className="flex justify-between items-end mb-2">
                <div>
                  <p className="text-sm font-medium text-gray-700">Stale Contacts</p>
                  <p className="text-xs text-gray-500">Need re-verification</p>
                </div>
                <div className="text-right">
                  <span className="text-lg font-semibold text-red-600">{stats?.stale_contacts?.toLocaleString() ?? 0}</span>
                  <div className="text-xs font-medium text-emerald-600 flex items-center justify-end gap-1 mt-0.5">
                    <TrendingDown className="w-3 h-3" /> 15% this month
                  </div>
                </div>
              </div>
              <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                <div className="h-full bg-red-500 rounded-full transition-all" style={{ width: `${100 - freshPct}%` }} />
              </div>
            </div>

            <div className="pt-4 border-t border-gray-100 flex justify-between items-center">
              <span className="text-sm font-medium text-gray-700">Duplicate Rate</span>
              <span className="px-2.5 py-1 bg-red-50 text-red-700 rounded text-sm font-medium">{stats?.duplicate_rate ?? 0}%</span>
            </div>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Section 6: Top Roles */}
        <Card padding="md">
          <h2 className="text-lg font-semibold text-gray-900 mb-6 flex items-center gap-2">
            <BarChart2 className="w-5 h-5 text-gray-400" /> Top Roles
          </h2>
          {stats?.top_roles && stats.top_roles.length > 0 ? (
            <div className="space-y-4">
              {stats.top_roles.map((r, i) => {
                const max = stats.top_roles[0].count;
                const pct = Math.round((r.count / max) * 100);
                return (
                  <div key={r.role || i}>
                    <div className="flex justify-between text-sm mb-1.5">
                      <span className="font-medium text-gray-700 capitalize">{r.role}</span>
                      <span className="text-gray-500 font-medium">{r.count.toLocaleString()}</span>
                    </div>
                    <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                      <div className="h-full bg-brand-500 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-gray-500 text-center py-4">No roles data available.</p>
          )}
        </Card>

        {/* Section 7: Top Companies */}
        <Card padding="md">
          <h2 className="text-lg font-semibold text-gray-900 mb-6 flex items-center gap-2">
            <Building2 className="w-5 h-5 text-gray-400" /> Top Companies
          </h2>
          {stats?.top_companies && stats.top_companies.length > 0 ? (
            <table className="w-full text-left">
              <thead>
                <tr>
                  <th className="py-2 text-xs font-medium text-gray-500 uppercase border-b border-gray-100">Company</th>
                  <th className="py-2 text-xs font-medium text-gray-500 uppercase border-b border-gray-100 text-right">Contacts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {stats.top_companies.map((c, i) => (
                  <tr key={c.name || i}>
                    <td className="py-3 text-sm font-medium text-gray-900">{c.name}</td>
                    <td className="py-3 text-sm text-gray-600 text-right">{c.count.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-gray-500 text-center py-4">No companies data available.</p>
          )}
        </Card>
      </div>
    </div>
  );
}

function StatCard({ 
  title, 
  value, 
  icon, 
  color = 'brand',
  trend
}: { 
  title: string; 
  value: string | number; 
  icon: React.ReactNode;
  color?: 'brand' | 'emerald' | 'red' | 'blue' | 'amber';
  trend?: { value: string; label: string; direction: 'up' | 'down', isGood: boolean }
}) {
  const bgColors = {
    brand: 'bg-brand-50',
    emerald: 'bg-emerald-50',
    red: 'bg-red-50',
    blue: 'bg-blue-50',
    amber: 'bg-amber-50',
  };

  const borderColors = {
    brand: 'border-brand-100',
    emerald: 'border-emerald-100',
    red: 'border-red-100',
    blue: 'border-blue-100',
    amber: 'border-amber-100',
  };

  return (
    <Card padding="md" className="flex flex-col justify-between h-full">
      <div className="flex items-center gap-4">
        <div className={`p-3 rounded-xl border ${bgColors[color]} ${borderColors[color]}`}>
          {icon}
        </div>
        <div>
          <p className="text-sm font-medium text-gray-500">{title}</p>
          <p className="text-2xl font-bold text-gray-900 mt-1">{value}</p>
        </div>
      </div>
      {trend && (
        <div className={`mt-4 text-xs font-medium flex items-center gap-1 ${trend.isGood ? 'text-emerald-600' : 'text-red-600'}`}>
          {trend.direction === 'up' ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
          {trend.value} {trend.label}
        </div>
      )}
    </Card>
  );
}
