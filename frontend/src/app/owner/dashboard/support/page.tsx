"use client";
import { PageSkeleton } from "@/components/organisms/PageSkeleton"
import dynamic from "next/dynamic"

import api from "@/lib/api";
import { useQuery } from "@tanstack/react-query";



const SupportHero = dynamic(() => import('@/components/organisms/SupportHero').then(m => m.SupportHero), { ssr: false })
const SupportKpiDashboard = dynamic(() => import('@/components/organisms/SupportKpiDashboard').then(m => m.SupportKpiDashboard), { ssr: false })
const TicketManagementGrid = dynamic(() => import('@/components/organisms/TicketManagementGrid').then(m => m.TicketManagementGrid), { ssr: false })
const PlatformIncidents = dynamic(() => import('@/components/organisms/PlatformIncidents').then(m => m.PlatformIncidents), { ssr: false })

export default function SupportCenterPage() {
  const { data: dashboardData, isLoading: loadingDashboard } = useQuery({
    queryKey: ['support-dashboard'],
    queryFn: async () => {
      const res = await api.get("/support/dashboard");
      return res.data;
    }
  });

  const { data: tickets, isLoading: loadingTickets } = useQuery({
    queryKey: ['support-tickets'],
    queryFn: async () => {
      const res = await api.get("/support/tickets");
      return res.data;
    }
  });

  const { data: incidents, isLoading: loadingIncidents } = useQuery({
    queryKey: ['support-incidents'],
    queryFn: async () => {
      const res = await api.get("/support/incidents");
      return res.data;
    }
  });

  const loading = loadingDashboard || loadingTickets || loadingIncidents;

  if (loading) return <PageSkeleton variant="list" />

  return (
    <div className="p-8 max-w-[1600px] mx-auto space-y-2 pb-24">
      <SupportHero activeIncidents={dashboardData?.kpis?.activeIncidents ?? 0} />
      <SupportKpiDashboard data={dashboardData} />
      
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-8">
        <div className="xl:col-span-2 space-y-8">
          <TicketManagementGrid tickets={tickets || []} />
        </div>
        <div className="xl:col-span-1 space-y-8">
          <PlatformIncidents incidents={incidents || []} />
        </div>
      </div>
    </div>
  );
}
