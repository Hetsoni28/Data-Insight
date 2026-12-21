'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import { SecurityEvent, ThreatIntelligence, UserSession } from '@/lib/securityOpsService';
import { ShieldCheck, ShieldAlert, Globe, MonitorSmartphone, AlertCircle, MapPin, Search, ArrowUpRight, Laptop, Smartphone, Monitor } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { PaginationControls } from '@/components/molecules/PaginationControls';
import api from '@/lib/api';
import { toast } from 'sonner';

interface SecurityOperationsCenterProps {
    events: SecurityEvent[] | undefined;
    threats: ThreatIntelligence[] | undefined;
    sessions: UserSession[] | undefined;
    isLoading: boolean;
}

export function SecurityOperationsCenter({ events, threats, sessions, isLoading }: SecurityOperationsCenterProps) {
    const [activeTab, setActiveTab] = useState<'events' | 'threats' | 'sessions'>('events');

    const tabs: { id: 'events' | 'threats' | 'sessions'; label: string; icon: React.ReactNode }[] = [
        { id: 'events', label: 'Live Events', icon: <AlertCircle className="w-4 h-4" /> },
        { id: 'threats', label: 'Threat Intelligence', icon: <Globe className="w-4 h-4" /> },
        { id: 'sessions', label: 'Sessions', icon: <MonitorSmartphone className="w-4 h-4" /> },
    ];

    return (
        <div className="mt-8">
            <div className="flex space-x-1 bg-slate-100 dark:bg-white/5 p-1 rounded-xl w-full max-w-2xl mb-6 border border-transparent dark:border-white/10">
                {tabs.map((tab) => (
                    <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id)}
                        className={`
                            relative flex items-center justify-center gap-2 w-full py-2.5 text-sm font-medium rounded-lg transition-all duration-200
                            ${activeTab === tab.id ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200 dark:hover:bg-white/5'}
                        `}
                    >
                        {activeTab === tab.id && (
                            <motion.div
                                layoutId="activeTab"
                                className="absolute inset-0 bg-white dark:bg-white/10 shadow-sm border border-slate-200/60 dark:border-white/10 rounded-lg"
                                transition={{ type: "spring", bounce: 0.2, duration: 0.6 }}
                            />
                        )}
                        <span className="relative z-10 flex items-center gap-2">
                            {tab.icon}
                            {tab.label}
                        </span>
                    </button>
                ))}
            </div>

            <div className="bg-white dark:bg-white/5 border border-slate-200/60 dark:border-white/10 rounded-2xl shadow-sm overflow-hidden transition-all duration-300">
                <AnimatePresence mode="wait">
                    {activeTab === 'events' && (
                        <motion.div key="events" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
                            <EventsTable events={events} isLoading={isLoading} />
                        </motion.div>
                    )}
                    {activeTab === 'threats' && (
                        <motion.div key="threats" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
                            <ThreatsBoard threats={threats} isLoading={isLoading} />
                        </motion.div>
                    )}
                    {activeTab === 'sessions' && (
                        <motion.div key="sessions" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
                            <SessionsTable sessions={sessions} isLoading={isLoading} />
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </div>
    );
}

// ----------------------------------------------------------------------
// Sub-Components
// ----------------------------------------------------------------------

function EventsTable({ events, isLoading }: { events?: SecurityEvent[], isLoading: boolean }) {
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    const totalItems = events?.length || 0;
    const totalPages = Math.ceil(totalItems / pageSize);
    const paginatedEvents = useMemo(() =>
        events?.slice((currentPage - 1) * pageSize, currentPage * pageSize) || [],
        [events, currentPage, pageSize]
    );

    if (isLoading) return <LoadingState />;

    return (
        <div className="overflow-x-auto flex flex-col h-full justify-between">
            <table className="w-full text-left text-sm whitespace-nowrap">
                <thead className="bg-slate-50 dark:bg-white/5 border-b border-slate-200/60 dark:border-white/10">
                    <tr>
                        <th className="p-4 font-semibold text-[13px] text-slate-500 dark:text-slate-400 uppercase tracking-wider">Time</th>
                        <th className="p-4 font-semibold text-[13px] text-slate-500 dark:text-slate-400 uppercase tracking-wider">Severity</th>
                        <th className="p-4 font-semibold text-[13px] text-slate-500 dark:text-slate-400 uppercase tracking-wider">Event Type</th>
                        <th className="p-4 font-semibold text-[13px] text-slate-500 dark:text-slate-400 uppercase tracking-wider">Actor / IP</th>
                        <th className="p-4 font-semibold text-[13px] text-slate-500 dark:text-slate-400 uppercase tracking-wider">Status</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                    {paginatedEvents.map((e) => (
                        <tr key={e.id} className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
                            <td className="p-4 text-slate-600 dark:text-slate-300">
                                {formatDistanceToNow(new Date(e.created_at), { addSuffix: true })}
                            </td>
                            <td className="p-4">
                                <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium border
                                    ${e.severity === 'critical' ? 'bg-red-100 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-400 dark:border-red-500/20' : 
                                      e.severity === 'high' ? 'bg-orange-100 text-orange-700 border-orange-200 dark:bg-orange-500/10 dark:text-orange-400 dark:border-orange-500/20' : 
                                      'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20'}
                                `}>
                                    {e.severity.toUpperCase()}
                                </span>
                            </td>
                            <td className="p-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                                {e.event_type}
                            </td>
                            <td className="p-4">
                                <div className="text-slate-900 dark:text-slate-100">{e.actor}</div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">{e.ip_address}</div>
                            </td>
                            <td className="p-4">
                                {e.resolved ? (
                                    <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1"><ShieldCheck className="w-4 h-4"/> Resolved</span>
                                ) : (
                                    <span className="text-rose-600 dark:text-rose-400 flex items-center gap-1"><ShieldAlert className="w-4 h-4"/> Active</span>
                                )}
                            </td>
                        </tr>
                    ))}
                    {totalItems === 0 && (
                        <tr>
                            <td colSpan={5} className="py-8 text-center text-slate-400 dark:text-slate-500 text-sm">
                                No security events recorded.
                            </td>
                        </tr>
                    )}
                </tbody>
            </table>
            
            {totalItems > 0 && (
                <PaginationControls 
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalItems={totalItems}
                    pageSize={pageSize}
                    onPageChange={setCurrentPage}
                    onPageSizeChange={setPageSize}
                />
            )}
        </div>
    );
}

function ThreatsBoard({ threats, isLoading }: { threats?: ThreatIntelligence[], isLoading: boolean }) {
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    const totalItems = threats?.length || 0;
    const totalPages = Math.ceil(totalItems / pageSize);
    const paginatedThreats = useMemo(() =>
        threats?.slice((currentPage - 1) * pageSize, currentPage * pageSize) || [],
        [threats, currentPage, pageSize]
    );

    if (isLoading) return <LoadingState />;

    return (
        <div className="p-6 flex flex-col h-full justify-between">
            <div className="flex items-center justify-between mb-6">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Active Threat Intelligence</h3>
                <div className="relative">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 transform -translate-y-1/2 text-slate-400" />
                    <input type="text" placeholder="Search IP or Country..." className="pl-9 pr-4 py-2 bg-slate-50 dark:bg-white/5 border border-slate-200/60 dark:border-white/10 rounded-lg text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500" />
                </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
                {paginatedThreats.map((t) => (
                    <div key={t.id} className="p-4 border border-slate-200/60 dark:border-white/10 rounded-xl bg-slate-50/50 dark:bg-white/5">
                        <div className="flex justify-between items-start mb-2">
                            <span className="font-mono font-medium text-rose-600 dark:text-rose-400">{t.indicator_value}</span>
                            <span className="px-2 py-0.5 bg-slate-200 dark:bg-white/10 text-xs rounded text-slate-600 dark:text-slate-300">{t.threat_type}</span>
                        </div>
                        <div className="flex items-center gap-4 text-sm text-slate-500 dark:text-slate-400 mt-4">
                            <div className="flex items-center gap-1"><MapPin className="w-3 h-3"/> {t.country || 'Unknown'}</div>
                            <div>Score: <span className="font-medium text-slate-700 dark:text-slate-300">{t.reputation_score}</span></div>
                        </div>
                    </div>
                ))}
                {totalItems === 0 && (
                    <div className="py-8 text-center text-slate-400 dark:text-slate-500 text-sm col-span-full">
                        No threat intelligence indicators active.
                    </div>
                )}
            </div>
            
            {totalItems > 0 && (
                <div className="mt-auto">
                    <PaginationControls 
                        currentPage={currentPage}
                        totalPages={totalPages}
                        totalItems={totalItems}
                        pageSize={pageSize}
                        onPageChange={setCurrentPage}
                        onPageSizeChange={setPageSize}
                    />
                </div>
            )}
        </div>
    );
}

function SessionsTable({ sessions, isLoading }: { sessions?: UserSession[], isLoading: boolean }) {
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    const totalItems = sessions?.length || 0;
    const totalPages = Math.ceil(totalItems / pageSize);
    const paginatedSessions = useMemo(() =>
        sessions?.slice((currentPage - 1) * pageSize, currentPage * pageSize) || [],
        [sessions, currentPage, pageSize]
    );

    const formatDate = (dateStr?: string) => {
        if (!dateStr) return 'Active now';
        try {
            const d = new Date(dateStr);
            if (isNaN(d.getTime())) return 'Active now';
            return formatDistanceToNow(d, { addSuffix: true });
        } catch {
            return 'Active now';
        }
    };

    const getDeviceIcon = (deviceName: string = '', os: string = '') => {
        const str = (deviceName + ' ' + os).toLowerCase();
        if (str.includes('phone') || str.includes('android') || str.includes('ios') || str.includes('iphone')) {
            return <Smartphone className="w-4 h-4 text-slate-500 dark:text-slate-400" />;
        }
        if (str.includes('macbook') || str.includes('laptop')) {
            return <Laptop className="w-4 h-4 text-slate-500 dark:text-slate-400" />;
        }
        return <Monitor className="w-4 h-4 text-slate-500 dark:text-slate-400" />;
    };

    if (isLoading) return <LoadingState />;

    return (
        <div className="overflow-x-auto flex flex-col justify-between">
            {/* Live Context Header */}
            <div className="p-4 border-b border-slate-200/60 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50 dark:bg-white/[0.02]">
                <div className="flex items-center gap-2.5">
                    <div className="relative flex h-2.5 w-2.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                    </div>
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {totalItems} Active Online Device Session{totalItems === 1 ? '' : 's'}
                    </span>
                    <span className="text-xs text-slate-400 dark:text-slate-500">•</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                        Real-time connected browser sessions
                    </span>
                </div>
                <Link 
                    href="/owner/dashboard/users"
                    className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1 bg-emerald-50 dark:bg-emerald-500/10 px-2.5 py-1 rounded-md border border-emerald-200 dark:border-emerald-500/20"
                >
                    <span>View all 5 Registered Users</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
            </div>

            <table className="w-full text-left text-sm whitespace-nowrap">
                <thead className="bg-slate-50 dark:bg-white/5 border-b border-slate-200/60 dark:border-white/10">
                    <tr>
                        <th className="p-4 font-semibold text-[13px] text-slate-500 dark:text-slate-400 uppercase tracking-wider">User Account</th>
                        <th className="p-4 font-semibold text-[13px] text-slate-500 dark:text-slate-400 uppercase tracking-wider">Device & Browser</th>
                        <th className="p-4 font-semibold text-[13px] text-slate-500 dark:text-slate-400 uppercase tracking-wider">Location / IP</th>
                        <th className="p-4 font-semibold text-[13px] text-slate-500 dark:text-slate-400 uppercase tracking-wider">Status / Activity</th>
                        <th className="p-4 font-semibold text-[13px] text-slate-500 dark:text-slate-400 uppercase tracking-wider text-right">Action</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                    {paginatedSessions.map((s) => (
                        <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
                            <td className="p-4">
                                <div className="text-slate-900 dark:text-slate-100 font-semibold">{s.user_name || s.user_email || 'User'}</div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
                                    <span>{s.user_email}</span>
                                    {s.user_role && (
                                        <span className="px-1.5 py-0.2 rounded text-[10px] uppercase font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20">
                                            {s.user_role}
                                        </span>
                                    )}
                                </div>
                            </td>
                            <td className="p-4">
                                <div className="text-slate-900 dark:text-slate-100 font-medium flex items-center gap-2">
                                    {getDeviceIcon(s.device_name, s.os)}
                                    <span>{s.device_name}</span>
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{s.os} • {s.browser}</div>
                            </td>
                            <td className="p-4">
                                <div className="text-slate-900 dark:text-slate-100 font-medium">{s.location}</div>
                                <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">{s.ip_address}</div>
                            </td>
                            <td className="p-4">
                                <div className="flex items-center gap-1.5">
                                    <span className="h-2 w-2 rounded-full bg-emerald-500 inline-block"></span>
                                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Online Now</span>
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    {formatDate(s.last_active_at)}
                                </div>
                            </td>
                            <td className="p-4 text-right">
                                <button 
                                    onClick={async () => {
                                        try {
                                            await api.delete('/owner/security/sessions/' + s.id);
                                            toast.success('Session revoked successfully');
                                            window.dispatchEvent(new Event('refresh-security'));
                                        } catch {
                                            toast.error('Failed to revoke session');
                                        }
                                    }}
                                    className="text-xs text-rose-600 hover:text-rose-700 dark:text-rose-400 dark:hover:text-rose-300 font-medium border border-rose-200 dark:border-rose-500/20 px-3 py-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors"
                                >
                                    Revoke
                                </button>
                            </td>
                        </tr>
                    ))}
                    {totalItems === 0 && (
                        <tr>
                            <td colSpan={5} className="py-12 text-center text-slate-400 dark:text-slate-500 text-sm">
                                No active user sessions found.
                            </td>
                        </tr>
                    )}
                </tbody>
            </table>
            
            {totalItems > 0 && (
                <PaginationControls 
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalItems={totalItems}
                    pageSize={pageSize}
                    onPageChange={setCurrentPage}
                    onPageSizeChange={setPageSize}
                />
            )}
        </div>
    );
}

function LoadingState() {
    return (
        <div className="p-6 space-y-4">
            {[...Array(5)].map((_, i) => (
                <div key={i} className="h-16 bg-slate-100 dark:bg-white/10 rounded-xl animate-pulse" />
            ))}
        </div>
    );
}
