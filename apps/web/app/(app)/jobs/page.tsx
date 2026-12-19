"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Briefcase,
  Bookmark,
  Calendar,
  CheckCircle2,
  ExternalLink,
  Globe,
  LayoutGrid,
  List,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";

import { useAuth } from "@/lib/auth-context";
import {
  jobTrackerApi,
  resumeApi,
  type JobApplication,
  type JobStatus,
  type PublicJob,
} from "@/lib/api";
import { pageVariants } from "@/lib/motion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const STATUS_META: Record<
  JobStatus,
  { label: string; badgeClass: string; columnClass: string }
> = {
  saved: {
    label: "Saved",
    badgeClass: "bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/20",
    columnClass: "border-t-slate-400",
  },
  applied: {
    label: "Applied",
    badgeClass: "bg-blue-500/15 text-blue-600 dark:text-blue-300 border-blue-500/20",
    columnClass: "border-t-blue-500",
  },
  interview: {
    label: "Interview",
    badgeClass: "bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/20",
    columnClass: "border-t-amber-500",
  },
  offer: {
    label: "Offer",
    badgeClass: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/20",
    columnClass: "border-t-emerald-500",
  },
  rejected: {
    label: "Rejected",
    badgeClass: "bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/20",
    columnClass: "border-t-rose-500",
  },
};

const ALL_STATUSES: JobStatus[] = ["saved", "applied", "interview", "offer", "rejected"];

interface ResumeOption {
  id: string;
  label: string;
}

interface FormState {
  id?: string;
  company_name: string;
  job_title: string;
  status: JobStatus;
  job_url: string;
  location: string;
  salary_range: string;
  applied_date: string;
  follow_up_date: string;
  resume_id: string;
  match_score: string;
  notes: string;
  job_description: string;
}

const emptyForm = (): FormState => ({
  company_name: "",
  job_title: "",
  status: "saved",
  job_url: "",
  location: "",
  salary_range: "",
  applied_date: "",
  follow_up_date: "",
  resume_id: "",
  match_score: "",
  notes: "",
  job_description: "",
});

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function isFollowUpSoonOrPast(dateStr: string | null): "overdue" | "soon" | null {
  if (!dateStr) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const target = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const diffDays = Math.round((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return "overdue";
  if (diffDays <= 3) return "soon";
  return null;
}

export default function JobsPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<"discover" | "applications">("discover");

  // My Applications state
  const [applications, setApplications] = useState<JobApplication[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [appsError, setAppsError] = useState("");
  const [viewMode, setViewMode] = useState<"board" | "list">("board");
  const [statusFilter, setStatusFilter] = useState<"all" | JobStatus>("all");
  const [appSearch, setAppSearch] = useState("");

  // Discover state
  const [publicJobs, setPublicJobs] = useState<PublicJob[]>([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverError, setDiscoverError] = useState("");
  const [discoverQuery, setDiscoverQuery] = useState("");
  const [discoverLocation, setDiscoverLocation] = useState("");
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [discoverPage, setDiscoverPage] = useState(1);
  const [discoverTotal, setDiscoverTotal] = useState(0);
  const [hasUserSkills, setHasUserSkills] = useState(false);
  const [savingSlug, setSavingSlug] = useState<string | null>(null);
  const [expandedSlug, setExpandedSlug] = useState<string | null>(null);

  // Resume dropdown options
  const [resumes, setResumes] = useState<ResumeOption[]>([]);

  // Modal state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  // Banner feedback
  const [notice, setNotice] = useState("");

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((prev) => (prev === msg ? "" : prev)), 3500);
  }, []);

  const loadApplications = useCallback(async () => {
    if (!user?.user_id) return;
    setAppsLoading(true);
    setAppsError("");
    try {
      const res = await jobTrackerApi.list(user.user_id);
      setApplications(res.applications || []);
    } catch (err) {
      setAppsError(err instanceof Error ? err.message : "Failed to load applications.");
    } finally {
      setAppsLoading(false);
    }
  }, [user?.user_id]);

  const loadDiscover = useCallback(
    async (opts?: { page?: number; q?: string; location?: string; remote?: boolean }) => {
      if (!user?.user_id) return;
      const targetPage = opts?.page ?? discoverPage;
      const targetQ = opts?.q ?? discoverQuery;
      const targetLoc = opts?.location ?? discoverLocation;
      const targetRemote = opts?.remote ?? remoteOnly;

      setDiscoverLoading(true);
      setDiscoverError("");
      try {
        const res = await jobTrackerApi.discover({
          userId: user.user_id,
          q: targetQ,
          location: targetLoc,
          remote: targetRemote,
          page: targetPage,
          limit: 24,
        });
        setPublicJobs(res.jobs || []);
        setDiscoverTotal(res.total || 0);
        setDiscoverPage(res.page || targetPage);
        setHasUserSkills(Boolean(res.has_user_skills));
      } catch (err) {
        setDiscoverError(err instanceof Error ? err.message : "Failed to load public jobs.");
      } finally {
        setDiscoverLoading(false);
      }
    },
    [user?.user_id, discoverPage, discoverQuery, discoverLocation, remoteOnly]
  );

  const loadResumes = useCallback(async () => {
    if (!user?.user_id) return;
    try {
      const res = await resumeApi.getAll(user.user_id);
      setResumes(
        (res.resumes || []).map((r, idx) => {
          const parsed = r.parsed_data as { contact?: { full_name?: string } } | null;
          const name = parsed?.contact?.full_name || `Resume #${idx + 1}`;
          return { id: r.id, label: `${name} (${formatDate(r.created_at)})` };
        })
      );
    } catch {
      // Non-critical for tracker functionality
    }
  }, [user?.user_id]);

  useEffect(() => {
    if (!user?.user_id) return;
    loadApplications();
    loadDiscover({ page: 1, q: "", location: "", remote: false });
    loadResumes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.user_id]);

  const handleDiscoverSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadDiscover({ page: 1 });
  };

  const handleTrackPublicJob = async (
    job: PublicJob,
    status: JobStatus,
    openLink: boolean
  ) => {
    if (!user?.user_id) return;
    if (openLink && job.job_url) {
      window.open(job.job_url, "_blank", "noopener,noreferrer");
    }
    setSavingSlug(job.external_id);
    try {
      const payload = {
        user_id: user.user_id,
        company_name: job.company_name,
        job_title: job.job_title,
        status,
        source: job.source || "arbeitnow",
        external_id: job.external_id,
        job_url: job.job_url,
        location: job.location,
        match_score: job.match_score,
        applied_date: status === "applied" ? todayIso() : null,
        job_description: job.job_description,
      };
      const res = await jobTrackerApi.create(payload);
      let trackedApp = res.application;

      // If it was already saved and user clicked "Apply & Track", upgrade to "applied"
      if (!res.created && status === "applied" && trackedApp.status === "saved") {
        const updated = await jobTrackerApi.update(trackedApp.id, {
          user_id: user.user_id,
          status: "applied",
          applied_date: trackedApp.applied_date || todayIso(),
        });
        trackedApp = updated.application;
      }

      setPublicJobs((prev) =>
        prev.map((j) =>
          j.external_id === job.external_id
            ? {
                ...j,
                already_tracked: true,
                tracked_id: trackedApp.id,
                tracked_status: (trackedApp.status?.toLowerCase() || status) as JobStatus,
              }
            : j
        )
      );
      setApplications((prev) => {
        const exists = prev.some((a) => a.id === trackedApp.id);
        if (exists) return prev.map((a) => (a.id === trackedApp.id ? trackedApp : a));
        return [trackedApp, ...prev];
      });
      showNotice(
        status === "applied"
          ? `Marked "${job.job_title}" as Applied.`
          : `Saved "${job.job_title}" to My Applications.`
      );
    } catch (err) {
      setDiscoverError(err instanceof Error ? err.message : "Failed to track job.");
    } finally {
      setSavingSlug(null);
    }
  };

  const openAddDialog = () => {
    setForm(emptyForm());
    setFormError("");
    setDialogOpen(true);
  };

  const openEditDialog = (app: JobApplication) => {
    const normalizedStatus = (ALL_STATUSES.includes(app.status?.toLowerCase() as JobStatus)
      ? app.status.toLowerCase()
      : "saved") as JobStatus;
    setForm({
      id: app.id,
      company_name: app.company_name || "",
      job_title: app.job_title || "",
      status: normalizedStatus,
      job_url: app.job_url || "",
      location: app.location || "",
      salary_range: app.salary_range || "",
      applied_date: app.applied_date || "",
      follow_up_date: app.follow_up_date || "",
      resume_id: app.resume_id || "",
      match_score: app.match_score !== null && app.match_score !== undefined ? String(app.match_score) : "",
      notes: app.notes || "",
      job_description: app.job_description || "",
    });
    setFormError("");
    setDialogOpen(true);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.user_id) return;
    if (!form.company_name.trim() || !form.job_title.trim()) {
      setFormError("Company name and job title are required.");
      return;
    }

    const parsedScore = form.match_score.trim() === "" ? null : Number(form.match_score);
    if (parsedScore !== null && (Number.isNaN(parsedScore) || parsedScore < 0 || parsedScore > 100)) {
      setFormError("Match score must be between 0 and 100.");
      return;
    }

    setSubmitting(true);
    setFormError("");
    try {
      const payload = {
        user_id: user.user_id,
        company_name: form.company_name.trim(),
        job_title: form.job_title.trim(),
        status: form.status,
        job_url: form.job_url.trim() || null,
        location: form.location.trim() || null,
        salary_range: form.salary_range.trim() || null,
        applied_date: form.applied_date || (form.status === "applied" ? todayIso() : null),
        follow_up_date: form.follow_up_date || null,
        resume_id: form.resume_id || null,
        match_score: parsedScore,
        notes: form.notes.trim() || null,
        job_description: form.job_description.trim() || null,
      };

      if (form.id) {
        const res = await jobTrackerApi.update(form.id, payload);
        setApplications((prev) =>
          prev.map((a) => (a.id === form.id ? res.application : a))
        );
        showNotice("Application updated.");
      } else {
        const res = await jobTrackerApi.create({ ...payload, source: "manual" });
        setApplications((prev) => [res.application, ...prev]);
        showNotice("Job added to your tracker.");
        setActiveTab("applications");
      }
      setDialogOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save job.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (app: JobApplication, nextStatus: JobStatus) => {
    if (!user?.user_id) return;
    try {
      const res = await jobTrackerApi.update(app.id, {
        user_id: user.user_id,
        status: nextStatus,
        applied_date: nextStatus === "applied" && !app.applied_date ? todayIso() : app.applied_date,
      });
      setApplications((prev) =>
        prev.map((a) => (a.id === app.id ? res.application : a))
      );
      if (app.external_id) {
        setPublicJobs((prev) =>
          prev.map((j) =>
            j.external_id === app.external_id ? { ...j, tracked_status: nextStatus } : j
          )
        );
      }
    } catch (err) {
      setAppsError(err instanceof Error ? err.message : "Failed to update status.");
    }
  };

  const handleDelete = async (app: JobApplication) => {
    if (!user?.user_id) return;
    try {
      await jobTrackerApi.remove(app.id, user.user_id);
      setApplications((prev) => prev.filter((a) => a.id !== app.id));
      if (app.external_id) {
        setPublicJobs((prev) =>
          prev.map((j) =>
            j.external_id === app.external_id
              ? { ...j, already_tracked: false, tracked_id: null, tracked_status: null }
              : j
          )
        );
      }
      showNotice("Removed from tracker.");
    } catch (err) {
      setAppsError(err instanceof Error ? err.message : "Failed to delete job.");
    }
  };

  const normalizedApps = useMemo(
    () =>
      applications.map((a) => ({
        ...a,
        status: (ALL_STATUSES.includes(a.status?.toLowerCase() as JobStatus)
          ? a.status.toLowerCase()
          : "saved") as JobStatus,
      })),
    [applications]
  );

  const filteredApps = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    return normalizedApps.filter((a) => {
      if (statusFilter !== "all" && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.job_title.toLowerCase().includes(q) ||
        a.company_name.toLowerCase().includes(q) ||
        (a.location || "").toLowerCase().includes(q) ||
        (a.notes || "").toLowerCase().includes(q)
      );
    });
  }, [normalizedApps, statusFilter, appSearch]);

  const stats = useMemo(() => {
    const counts: Record<JobStatus, number> = {
      saved: 0,
      applied: 0,
      interview: 0,
      offer: 0,
      rejected: 0,
    };
    for (const a of normalizedApps) counts[a.status] += 1;
    return { total: normalizedApps.length, ...counts };
  }, [normalizedApps]);

  const renderAppCard = (app: JobApplication) => {
    const meta = STATUS_META[app.status] || STATUS_META.saved;
    const followUpState = isFollowUpSoonOrPast(app.follow_up_date);
    return (
      <Card
        key={app.id}
        className="p-4 rounded-2xl bg-card border-border/60 space-y-3"
      >
        <div className="space-y-1">
          <div className="flex items-start justify-between gap-2">
            <h4 className="font-bold text-sm text-foreground leading-snug">
              {app.job_title}
            </h4>
            <Badge variant="outline" className="text-[10px] shrink-0 capitalize">
              {app.source === "arbeitnow" ? "Arbeitnow" : "Manual"}
            </Badge>
          </div>
          <p className="text-xs font-medium text-muted-foreground">{app.company_name}</p>
        </div>

        <div className="flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
          {app.location && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3 w-3" />
              {app.location}
            </span>
          )}
          {app.match_score !== null && app.match_score !== undefined && (
            <span className="inline-flex items-center gap-1 text-primary font-semibold">
              <Sparkles className="h-3 w-3" />
              {Math.round(Number(app.match_score))}% match
            </span>
          )}
          {app.follow_up_date && (
            <span
              className={`inline-flex items-center gap-1 font-medium ${
                followUpState === "overdue"
                  ? "text-rose-500"
                  : followUpState === "soon"
                  ? "text-amber-500"
                  : ""
              }`}
            >
              <Calendar className="h-3 w-3" />
              Follow up {formatDate(app.follow_up_date)}
            </span>
          )}
        </div>

        {app.notes && (
          <p className="text-xs text-muted-foreground line-clamp-2">{app.notes}</p>
        )}

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/40">
          <select
            value={app.status}
            onChange={(e) => handleStatusChange(app, e.target.value as JobStatus)}
            className={`text-[11px] font-semibold px-2 py-1 rounded-lg border bg-background cursor-pointer ${meta.badgeClass}`}
          >
            {ALL_STATUSES.map((s) => (
              <option key={s} value={s} className="bg-background text-foreground">
                {STATUS_META[s].label}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1">
            {app.job_url && (
              <a
                href={app.job_url}
                target="_blank"
                rel="noopener noreferrer"
                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                title="Open listing"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            <button
              onClick={() => openEditDialog(app)}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              title="Edit"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => handleDelete(app)}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
              title="Delete"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </Card>
    );
  };

  return (
    <motion.div
      variants={pageVariants}
      initial="hidden"
      animate="show"
      className="space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
            — JOB TRACKER
          </div>
          <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight">
            Track your <span className="text-tertiary">opportunities</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            Discover public tech jobs via Arbeitnow or manually add any role you apply to.
          </p>
        </div>

        <Button onClick={openAddDialog} className="rounded-xl gap-2 self-start sm:self-auto">
          <Plus className="h-4 w-4" />
          Add Manual Job
        </Button>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-4 py-2.5 text-sm flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </div>
      )}

      {/* Main Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 bg-muted/60 p-1 rounded-full border border-border/50">
          <button
            onClick={() => setActiveTab("discover")}
            className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold transition-colors ${
              activeTab === "discover"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            Discover Jobs
          </button>
          <button
            onClick={() => setActiveTab("applications")}
            className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold transition-colors ${
              activeTab === "applications"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Briefcase className="h-3.5 w-3.5" />
            My Applications
            <span className="px-1.5 py-0.5 rounded-full bg-background/20 text-[10px]">
              {stats.total}
            </span>
          </button>
        </div>

        {activeTab === "applications" && (
          <div className="inline-flex items-center gap-1 bg-muted/60 p-1 rounded-xl border border-border/50">
            <button
              onClick={() => setViewMode("board")}
              className={`p-1.5 rounded-lg transition-colors ${
                viewMode === "board"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              title="Board view"
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              onClick={() => setViewMode("list")}
              className={`p-1.5 rounded-lg transition-colors ${
                viewMode === "list"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              title="List view"
            >
              <List className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: DISCOVER PUBLIC JOBS (ARBEITNOW) */}
      {activeTab === "discover" && (
        <div className="space-y-4">
          <Card className="p-4 rounded-2xl bg-card border-border/60">
            <form onSubmit={handleDiscoverSubmit} className="flex flex-col md:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={discoverQuery}
                  onChange={(e) => setDiscoverQuery(e.target.value)}
                  placeholder="Role, skill, or company (e.g. React, Python, Engineer)..."
                  className="pl-9 rounded-xl"
                />
              </div>
              <div className="relative md:w-52">
                <MapPin className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={discoverLocation}
                  onChange={(e) => setDiscoverLocation(e.target.value)}
                  placeholder="Location (e.g. Berlin)"
                  className="pl-9 rounded-xl"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-sm text-foreground px-3 py-2 rounded-xl border border-border/60 bg-muted/30 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={remoteOnly}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setRemoteOnly(checked);
                    loadDiscover({ page: 1, remote: checked });
                  }}
                  className="accent-primary"
                />
                Remote only
              </label>
              <Button type="submit" disabled={discoverLoading} className="rounded-xl shrink-0">
                {discoverLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Search"}
              </Button>
            </form>
            <div className="flex flex-wrap items-center justify-between gap-2 mt-3 text-[11px] text-muted-foreground">
              <span>
                Showing {publicJobs.length} of {discoverTotal} listings
                {hasUserSkills ? " (sorted by skill overlap with your resume)" : ""}
              </span>
              <span>
                Public listings powered by{" "}
                <a
                  href="https://www.arbeitnow.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline font-medium"
                >
                  Arbeitnow
                </a>
              </span>
            </div>
          </Card>

          {discoverError && (
            <Card className="p-4 rounded-2xl border-rose-500/30 bg-rose-500/10 text-sm text-rose-600 dark:text-rose-300">
              {discoverError}
            </Card>
          )}

          {discoverLoading ? (
            <div className="flex items-center justify-center py-16 text-sm text-muted-foreground gap-2">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
              Loading public jobs from Arbeitnow...
            </div>
          ) : publicJobs.length === 0 ? (
            <Card className="p-10 rounded-3xl text-center text-sm text-muted-foreground">
              No matching public jobs found. Try clearing your filters or switching pages.
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {publicJobs.map((job) => {
                const isExpanded = expandedSlug === job.external_id;
                const isSaving = savingSlug === job.external_id;
                const trackedMeta = job.tracked_status
                  ? STATUS_META[job.tracked_status] || STATUS_META.saved
                  : null;
                return (
                  <Card
                    key={job.external_id}
                    className="p-5 rounded-2xl bg-card border-border/60 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-bold text-base text-foreground leading-snug">
                            {job.job_title}
                          </h3>
                          <p className="text-sm text-muted-foreground font-medium">
                            {job.company_name}
                          </p>
                        </div>
                        {job.match_score !== null && (
                          <Badge className="bg-primary/15 text-primary border-primary/25 shrink-0">
                            {job.match_score}% match
                          </Badge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        {job.location && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5" />
                            {job.location}
                          </span>
                        )}
                        {job.remote && (
                          <Badge variant="outline" className="text-[10px]">
                            Remote
                          </Badge>
                        )}
                        {job.posted_at && <span>Posted {formatDate(job.posted_at)}</span>}
                        {trackedMeta && (
                          <Badge className={`text-[10px] ${trackedMeta.badgeClass}`}>
                            {trackedMeta.label}
                          </Badge>
                        )}
                      </div>

                      {job.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {job.tags.slice(0, 5).map((tag) => (
                            <span
                              key={tag}
                              className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {job.matched_skills.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="text-primary font-semibold">Matched:</span>
                          {job.matched_skills.map((s) => (
                            <span
                              key={s}
                              className="px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium"
                            >
                              {s}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap">
                        {isExpanded ? job.job_description : job.description_preview}
                        {job.job_description.length > 260 && (
                          <button
                            onClick={() =>
                              setExpandedSlug(isExpanded ? null : job.external_id)
                            }
                            className="ml-1.5 text-primary font-semibold hover:underline"
                          >
                            {isExpanded ? "Show less" : "Read more"}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-border/40">
                      <Button
                        size="sm"
                        disabled={isSaving}
                        onClick={() => handleTrackPublicJob(job, "applied", true)}
                        className="rounded-xl gap-1.5"
                      >
                        {isSaving ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ExternalLink className="h-3.5 w-3.5" />
                        )}
                        {job.tracked_status === "applied" ? "Open Listing" : "Apply & Track"}
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isSaving || job.already_tracked}
                        onClick={() => handleTrackPublicJob(job, "saved", false)}
                        className="rounded-xl gap-1.5"
                      >
                        <Bookmark className="h-3.5 w-3.5" />
                        {job.already_tracked ? "Tracked" : "Save"}
                      </Button>

                      <a
                        href={job.job_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ml-auto text-[11px] text-muted-foreground hover:text-primary hover:underline"
                      >
                        Source: Arbeitnow
                      </a>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          <div className="flex items-center justify-center gap-3 pt-2">
            <Button
              variant="outline"
              size="sm"
              disabled={discoverPage <= 1 || discoverLoading}
              onClick={() => loadDiscover({ page: discoverPage - 1 })}
              className="rounded-xl"
            >
              Previous
            </Button>
            <span className="text-xs text-muted-foreground font-medium">
              Page {discoverPage}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={discoverLoading || publicJobs.length === 0}
              onClick={() => loadDiscover({ page: discoverPage + 1 })}
              className="rounded-xl"
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {/* TAB 2: MY APPLICATIONS (MANUAL + TRACKED) */}
      {activeTab === "applications" && (
        <div className="space-y-4">
          {/* Summary Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { label: "Total", value: stats.total },
              { label: "Saved", value: stats.saved },
              { label: "Applied", value: stats.applied },
              { label: "Interview", value: stats.interview },
              { label: "Offers", value: stats.offer },
            ].map((item) => (
              <Card
                key={item.label}
                className="p-4 rounded-2xl bg-card border-border/60 text-center"
              >
                <div className="text-2xl font-extrabold text-foreground">{item.value}</div>
                <div className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">
                  {item.label}
                </div>
              </Card>
            ))}
          </div>

          {/* Filters */}
          <Card className="p-3 rounded-2xl bg-card border-border/60 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={appSearch}
                onChange={(e) => setAppSearch(e.target.value)}
                placeholder="Search tracked jobs by role, company, location, or notes..."
                className="pl-9 rounded-xl"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "all" | JobStatus)}
              className="text-sm px-3 py-2 rounded-xl border border-border/60 bg-background"
            >
              <option value="all">All statuses</option>
              {ALL_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_META[s].label}
                </option>
              ))}
            </select>
          </Card>

          {appsError && (
            <Card className="p-4 rounded-2xl border-rose-500/30 bg-rose-500/10 text-sm text-rose-600 dark:text-rose-300">
              {appsError}
            </Card>
          )}

          {appsLoading ? (
            <div className="flex items-center justify-center py-16 text-sm text-muted-foreground gap-2">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
              Loading your applications...
            </div>
          ) : normalizedApps.length === 0 ? (
            <Card className="p-10 rounded-3xl text-center space-y-3 bg-card border-border/60">
              <div className="h-14 w-14 rounded-2xl bg-primary/15 flex items-center justify-center text-primary mx-auto">
                <Briefcase className="h-7 w-7" />
              </div>
              <h3 className="text-lg font-bold text-foreground">No tracked jobs yet</h3>
              <p className="text-sm text-muted-foreground max-w-sm mx-auto">
                Save or apply to a role from Discover Jobs, or click Add Manual Job to track any application.
              </p>
              <div className="flex justify-center gap-2 pt-2">
                <Button
                  variant="outline"
                  onClick={() => setActiveTab("discover")}
                  className="rounded-xl"
                >
                  Browse Public Jobs
                </Button>
                <Button onClick={openAddDialog} className="rounded-xl gap-1.5">
                  <Plus className="h-4 w-4" />
                  Add Manual Job
                </Button>
              </div>
            </Card>
          ) : viewMode === "board" ? (
            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3">
              {ALL_STATUSES.filter((s) => statusFilter === "all" || statusFilter === s).map(
                (status) => {
                  const items = filteredApps.filter((a) => a.status === status);
                  return (
                    <div
                      key={status}
                      className={`rounded-2xl bg-muted/30 border border-border/50 border-t-4 ${STATUS_META[status].columnClass} p-3 space-y-3 min-h-[180px]`}
                    >
                      <div className="flex items-center justify-between px-1">
                        <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                          {STATUS_META[status].label}
                        </span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-background border border-border/50 text-muted-foreground">
                          {items.length}
                        </span>
                      </div>
                      <div className="space-y-2.5">
                        {items.length === 0 ? (
                          <p className="text-[11px] text-muted-foreground text-center py-6">
                            No jobs
                          </p>
                        ) : (
                          items.map(renderAppCard)
                        )}
                      </div>
                    </div>
                  );
                }
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredApps.map(renderAppCard)}
            </div>
          )}
        </div>
      )}

      {/* ADD / EDIT MODAL */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle>{form.id ? "Edit Job Application" : "Add Manual Job"}</DialogTitle>
            <DialogDescription>
              Track any job application, deadline, notes, and linked resume.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveForm} className="space-y-3">
            {formError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300 px-3 py-2 text-xs">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Company *</label>
                <Input
                  value={form.company_name}
                  onChange={(e) => setForm((f) => ({ ...f, company_name: e.target.value }))}
                  placeholder="Acme Inc."
                  className="bg-background text-foreground dark:bg-background"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Job Title *</label>
                <Input
                  value={form.job_title}
                  onChange={(e) => setForm((f) => ({ ...f, job_title: e.target.value }))}
                  placeholder="Software Engineer"
                  className="bg-background text-foreground dark:bg-background"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Status</label>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, status: e.target.value as JobStatus }))
                  }
                  className="w-full h-9 px-3 rounded-lg border border-input bg-background text-foreground text-sm"
                >
                  {ALL_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_META[s].label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Location</label>
                <Input
                  value={form.location}
                  onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
                  placeholder="Remote / City"
                  className="bg-background text-foreground dark:bg-background"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Job URL</label>
                <Input
                  value={form.job_url}
                  onChange={(e) => setForm((f) => ({ ...f, job_url: e.target.value }))}
                  placeholder="https://..."
                  className="bg-background text-foreground dark:bg-background"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Salary Range</label>
                <Input
                  value={form.salary_range}
                  onChange={(e) => setForm((f) => ({ ...f, salary_range: e.target.value }))}
                  placeholder="$80k - $100k"
                  className="bg-background text-foreground dark:bg-background"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Applied Date</label>
                <Input
                  type="date"
                  value={form.applied_date}
                  onChange={(e) => setForm((f) => ({ ...f, applied_date: e.target.value }))}
                  className="bg-background text-foreground dark:bg-background"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Follow-up / Deadline</label>
                <Input
                  type="date"
                  value={form.follow_up_date}
                  onChange={(e) => setForm((f) => ({ ...f, follow_up_date: e.target.value }))}
                  className="bg-background text-foreground dark:bg-background"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Linked Resume</label>
                <select
                  value={form.resume_id}
                  onChange={(e) => setForm((f) => ({ ...f, resume_id: e.target.value }))}
                  className="w-full h-9 px-3 rounded-lg border border-input bg-background text-foreground text-sm"
                >
                  <option value="">None</option>
                  {resumes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Match Score (0–100)</label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={form.match_score}
                  onChange={(e) => setForm((f) => ({ ...f, match_score: e.target.value }))}
                  placeholder="Optional"
                  className="bg-background text-foreground dark:bg-background"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold">Notes</label>
              <textarea
                rows={3}
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="Recruiter contact, referral details, interview prep notes..."
                className="w-full px-3 py-2 rounded-lg border border-input bg-background text-foreground text-sm resize-y"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold">Job Description (optional)</label>
              <textarea
                rows={3}
                value={form.job_description}
                onChange={(e) =>
                  setForm((f) => ({ ...f, job_description: e.target.value }))
                }
                placeholder="Paste the JD here for reference..."
                className="w-full px-3 py-2 rounded-lg border border-input bg-background text-foreground text-sm resize-y"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                className="rounded-xl"
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting} className="rounded-xl">
                {submitting && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
                {form.id ? "Save Changes" : "Add Job"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
