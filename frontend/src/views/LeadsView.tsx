import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowUpDown,
  Download,
  ExternalLink,
  Filter,
  RefreshCw,
  Search,
  Send,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LeadDetailDrawer } from "../components/LeadDetailDrawer";
import { LeadStatusBadge, PlatformBadge, ScorePill } from "../components/StatusBadge";
import { api } from "../lib/api";
import { openExternalUrl } from "../lib/desktop";
import { cn, formatNumber, formatRelativeTime } from "../lib/utils";
import { useAppStore } from "../store/useAppStore";
import type { Lead, LeadStatus, PlatformType } from "../types";

export function LeadsView() {
  const {
    selectedLeadIds,
    setSelectedLeadIds,
    toggleLeadSelection,
    clearSelectedLeads,
    setDrawerLead,
    openOutreachWithLeads,
    pushToast,
  } = useAppStore();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sorting, setSorting] = useState<SortingState>([]);

  // Smart Filters (PRD §4.2)
  const [search, setSearch] = useState("");
  const [platformFilter, setPlatformFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [hasEmailFilter, setHasEmailFilter] = useState<"ALL" | "YES" | "NO">("ALL");
  const [audiencePreset, setAudiencePreset] = useState<"ALL" | "5K_50K" | "1K_10K" | "50K_PLUS">("ALL");
  const [scoreFilter, setScoreFilter] = useState<"ALL" | "UNDER_50" | "UNDER_75">("ALL");

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const tableContainerRef = useRef<HTMLDivElement | null>(null);

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    try {
      const audienceBounds =
        audiencePreset === "5K_50K"
          ? { min_audience: 5000, max_audience: 50000 }
          : audiencePreset === "1K_10K"
            ? { min_audience: 1000, max_audience: 10000 }
            : audiencePreset === "50K_PLUS"
              ? { min_audience: 50000 }
              : {};

      const res = await api.listLeads({
        search: search || undefined,
        platform: platformFilter || undefined,
        status: statusFilter || undefined,
        has_email: hasEmailFilter === "ALL" ? undefined : hasEmailFilter === "YES",
        max_website_score:
          scoreFilter === "UNDER_50" ? 50 : scoreFilter === "UNDER_75" ? 75 : undefined,
        ...audienceBounds,
        limit: 10000,
      });
      setLeads(res.leads);
      setTotal(res.total);
    } catch (err) {
      pushToast({
        type: "error",
        title: "Failed to load leads",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [audiencePreset, hasEmailFilter, platformFilter, pushToast, scoreFilter, search, statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchLeads();
    }, 150);
    return () => clearTimeout(timer);
  }, [fetchLeads]);

  // Ctrl+F focuses CRM search on Leads view
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const allVisibleSelected =
    leads.length > 0 && leads.every((l) => selectedLeadIds.includes(l.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(leads.map((l) => l.id));
      setSelectedLeadIds(selectedLeadIds.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set([...selectedLeadIds, ...leads.map((l) => l.id)]);
      setSelectedLeadIds(Array.from(merged));
    }
  };

  const columns = useMemo<ColumnDef<Lead>[]>(
    () => [
      {
        id: "select",
        size: 40,
        header: () => (
          <input
            type="checkbox"
            checked={allVisibleSelected}
            onChange={toggleSelectAllVisible}
            aria-label="Select all visible leads"
            className="h-3.5 w-3.5 rounded border-borderStrong accent-indigo-500 cursor-pointer"
          />
        ),
        cell: ({ row }) => {
          const checked = selectedLeadIds.includes(row.original.id);
          return (
            <div onClick={(e) => e.stopPropagation()}>
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggleLeadSelection(row.original.id)}
                aria-label={`Select ${row.original.name}`}
                className="h-3.5 w-3.5 rounded border-borderStrong accent-indigo-500 cursor-pointer"
              />
            </div>
          );
        },
      },
      {
        accessorKey: "name",
        header: "Lead / Channel",
        size: 230,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate font-medium text-textPrimary">{row.original.name}</div>
            <div className="truncate font-mono text-[11px] text-textMuted">
              {row.original.niche}
              {row.original.location ? ` · ${row.original.location}` : ""}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "platform",
        header: "Platform",
        size: 118,
        cell: ({ row }) => <PlatformBadge platform={row.original.platform} />,
      },
      {
        accessorKey: "email",
        header: "Contact Email",
        size: 205,
        cell: ({ row }) => (
          <span className="block truncate font-mono text-[11.5px] text-textSecondary">
            {row.original.email || <span className="text-textMuted">No email</span>}
          </span>
        ),
      },
      {
        accessorKey: "audience_count",
        header: "Audience",
        size: 100,
        cell: ({ row }) => (
          <span className="font-mono text-[12px] tabular-nums text-textPrimary">
            {formatNumber(row.original.audience_count)}
          </span>
        ),
      },
      {
        accessorKey: "website_score",
        header: "Audit",
        size: 86,
        cell: ({ row }) => <ScorePill score={row.original.website_score} />,
      },
      {
        accessorKey: "status",
        header: "Status",
        size: 108,
        cell: ({ row }) => <LeadStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "created_at",
        header: "Added",
        size: 92,
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-textMuted">
            {formatRelativeTime(row.original.created_at)}
          </span>
        ),
      },
      {
        id: "open",
        size: 44,
        header: "",
        cell: ({ row }) => (
          <button
            onClick={(e) => {
              e.stopPropagation();
              openExternalUrl(row.original.handle_or_url);
            }}
            title="Open profile or website"
            className="flex h-6 w-6 items-center justify-center rounded text-textMuted hover:bg-hover hover:text-textPrimary"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
        ),
      },
    ],
    [allVisibleSelected, selectedLeadIds, toggleLeadSelection]
  );

  const table = useReactTable({
    data: leads,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const { rows } = table.getRowModel();

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => tableContainerRef.current,
    estimateSize: () => 48,
    overscan: 14,
  });

  const handleBulkStatus = async (status: LeadStatus) => {
    if (selectedLeadIds.length === 0) return;
    try {
      await api.bulkUpdateStatus(selectedLeadIds, status);
      pushToast({
        type: "success",
        title: `Updated ${selectedLeadIds.length} leads to ${status}`,
      });
      clearSelectedLeads();
      fetchLeads();
    } catch (err) {
      pushToast({
        type: "error",
        title: "Bulk update failed",
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleExportCsv = async () => {
    try {
      const csv = await api.exportLeadsCsv({
        search: search || undefined,
        platform: platformFilter || undefined,
        status: statusFilter || undefined,
        has_email: hasEmailFilter === "ALL" ? undefined : hasEmailFilter === "YES",
      });
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `outreachforge_leads_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast({ type: "success", title: "Exported filtered leads to CSV" });
    } catch (err) {
      pushToast({
        type: "error",
        title: "CSV export failed",
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <div className="relative flex h-full flex-col overflow-hidden">
      {/* Top Toolbar */}
      <div className="border-b border-borderSubtle bg-surface px-5 py-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="text-[17px] font-semibold tracking-tight text-textPrimary">
              Leads CRM
            </h1>
            <span className="rounded-md border border-borderSubtle bg-elevated px-2 py-0.5 font-mono text-[11px] tabular-nums text-textSecondary">
              {total.toLocaleString()} leads
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={fetchLeads}
              className="inline-flex items-center gap-1.5 rounded-md border border-borderSubtle bg-elevated px-2.5 py-1.5 text-[12px] font-medium text-textSecondary hover:bg-hover hover:text-textPrimary"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              Refresh
            </button>
            <button
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-md border border-borderSubtle bg-elevated px-2.5 py-1.5 text-[12px] font-medium text-textSecondary hover:bg-hover hover:text-textPrimary"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        {/* Smart Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 max-w-[320px]">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-textMuted" />
            <input
              ref={searchInputRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, handle, niche... (Ctrl+F)"
              className="w-full rounded-md border border-borderSubtle bg-elevated py-1.5 pl-8 pr-7 text-[12.5px] text-textPrimary placeholder:text-textMuted focus:border-accent focus:outline-none"
            />
            {search && (
              <button
                onClick={() => setSearch("")}
                className="absolute right-2 top-2 text-textMuted hover:text-textPrimary"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 text-[11.5px] text-textMuted">
            <Filter className="h-3.5 w-3.5" />
          </div>

          <select
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value)}
            aria-label="Filter by platform"
            className="rounded-md border border-borderSubtle bg-elevated px-2.5 py-1.5 text-[12px] text-textPrimary focus:border-accent focus:outline-none"
          >
            <option value="">All Platforms</option>
            {(["YOUTUBE", "INSTAGRAM", "FACEBOOK", "WEBSITE"] as PlatformType[]).map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={audiencePreset}
            onChange={(e) => setAudiencePreset(e.target.value as typeof audiencePreset)}
            aria-label="Filter by audience range"
            className="rounded-md border border-borderSubtle bg-elevated px-2.5 py-1.5 text-[12px] text-textPrimary focus:border-accent focus:outline-none"
          >
            <option value="ALL">Audience: Any</option>
            <option value="1K_10K">1,000 – 10,000</option>
            <option value="5K_50K">5,000 – 50,000</option>
            <option value="50K_PLUS">50,000+</option>
          </select>

          <select
            value={hasEmailFilter}
            onChange={(e) => setHasEmailFilter(e.target.value as typeof hasEmailFilter)}
            aria-label="Filter by email presence"
            className="rounded-md border border-borderSubtle bg-elevated px-2.5 py-1.5 text-[12px] text-textPrimary focus:border-accent focus:outline-none"
          >
            <option value="ALL">Email: Any</option>
            <option value="YES">Has Email = Yes</option>
            <option value="NO">Has Email = No</option>
          </select>

          <select
            value={scoreFilter}
            onChange={(e) => setScoreFilter(e.target.value as typeof scoreFilter)}
            aria-label="Filter by website audit score"
            className="rounded-md border border-borderSubtle bg-elevated px-2.5 py-1.5 text-[12px] text-textPrimary focus:border-accent focus:outline-none"
          >
            <option value="ALL">Audit Score: Any</option>
            <option value="UNDER_50">Score &lt; 50/100</option>
            <option value="UNDER_75">Score &lt; 75/100</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by outreach status"
            className="rounded-md border border-borderSubtle bg-elevated px-2.5 py-1.5 text-[12px] text-textPrimary focus:border-accent focus:outline-none"
          >
            <option value="">Status: All</option>
            {(["NEW", "QUEUED", "CONTACTED", "REPLIED", "DNC"] as LeadStatus[]).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Virtualized Data Table */}
      <div ref={tableContainerRef} className="flex-1 overflow-auto bg-canvas">
        <table className="w-full min-w-[960px] border-collapse text-left">
          <thead className="sticky top-0 z-10 border-b border-borderSubtle bg-surface text-[11px] font-medium uppercase tracking-wider text-textMuted">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((header) => {
                  const sortable = header.column.getCanSort();
                  return (
                    <th
                      key={header.id}
                      style={{ width: header.getSize() }}
                      className="px-3 py-2.5 select-none"
                    >
                      {header.isPlaceholder ? null : sortable && header.id !== "select" && header.id !== "open" ? (
                        <button
                          onClick={header.column.getToggleSortingHandler()}
                          className="inline-flex items-center gap-1 hover:text-textPrimary"
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          <ArrowUpDown className="h-3 w-3 opacity-60" />
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>

          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="py-16 text-center text-[13px] text-textMuted">
                  {loading
                    ? "Loading leads..."
                    : "No leads match these filters. Run a discovery job in Discover to populate your CRM."}
                </td>
              </tr>
            ) : (
              <>
                {rowVirtualizer.getVirtualItems().length > 0 && (
                  <tr style={{ height: `${rowVirtualizer.getVirtualItems()[0].start}px` }} />
                )}
                {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                  const row = rows[virtualRow.index];
                  const selected = selectedLeadIds.includes(row.original.id);
                  return (
                    <tr
                      key={row.id}
                      onClick={() => setDrawerLead(row.original)}
                      style={{ height: `${virtualRow.size}px` }}
                      className={cn(
                        "cursor-pointer border-b border-borderSubtle transition-colors duration-75",
                        selected ? "bg-[var(--accent-soft)]" : "hover:bg-hover"
                      )}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td
                          key={cell.id}
                          style={{ width: cell.column.getSize() }}
                          className="px-3 py-2"
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  );
                })}
                {rowVirtualizer.getVirtualItems().length > 0 && (
                  <tr
                    style={{
                      height: `${
                        rowVirtualizer.getTotalSize() -
                        rowVirtualizer.getVirtualItems()[rowVirtualizer.getVirtualItems().length - 1]
                          .end
                      }px`,
                    }}
                  />
                )}
              </>
            )}
          </tbody>
        </table>
      </div>

      {/* Floating Bulk Action Bar */}
      {selectedLeadIds.length > 0 && (
        <div className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-borderStrong bg-surface px-4 py-2.5 shadow-2xl">
          <span className="font-mono text-[12px] font-semibold tabular-nums text-textPrimary">
            {selectedLeadIds.length} selected
          </span>
          <div className="h-4 w-px bg-borderSubtle" />
          <button
            onClick={() => openOutreachWithLeads(selectedLeadIds, "composer")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[12px] font-medium text-white hover:bg-accentHover"
          >
            <Send className="h-3.5 w-3.5" />
            Start Outreach
          </button>
          <button
            onClick={() => handleBulkStatus("REPLIED")}
            className="rounded-md border border-borderSubtle bg-elevated px-2.5 py-1.5 text-[11.5px] text-textSecondary hover:bg-hover hover:text-textPrimary"
          >
            Mark Replied
          </button>
          <button
            onClick={() => handleBulkStatus("DNC")}
            className="rounded-md border border-borderSubtle bg-elevated px-2.5 py-1.5 text-[11.5px] text-rose-400 hover:bg-rose-500/15"
          >
            Mark DNC
          </button>
          <button
            onClick={clearSelectedLeads}
            className="rounded p-1 text-textMuted hover:bg-hover hover:text-textPrimary"
            title="Clear selection"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <LeadDetailDrawer onLeadUpdated={fetchLeads} />
    </div>
  );
}
