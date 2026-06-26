import React, { useState, useEffect, useRef } from 'react';
import { X, Check, XCircle, Loader2, Clock, ChevronDown, Activity } from 'lucide-react';
import { useLayoutStore } from '../store/layoutStore';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

interface JobRecord {
  jobId: string;
  type: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  stage?: string;
  percent?: number;
  startedAt?: number;
  completedAt?: number;
  durationMs?: number;
  error?: string;
}

interface LiveProgress {
  stage: string;
  percent: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

const JOB_TYPE_LABELS: Record<string, { label: string; color: string }> = {
  export: { label: 'Export', color: '#3b82f6' },
  autoedit: { label: 'Auto-Edit', color: '#8b5cf6' },
  transcribe: { label: 'Transcribe', color: '#06b6d4' },
  broll: { label: 'B-Roll', color: '#10b981' },
  denoise: { label: 'Denoise', color: '#f59e0b' },
  tts: { label: 'TTS', color: '#ec4899' },
  'model-download': { label: 'Download', color: '#6366f1' },
};

function formatDuration(ms?: number): string {
  if (!ms) return '';
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
}

function JobTypeBadge({ type }: { type: string }) {
  const info = JOB_TYPE_LABELS[type] || { label: type, color: '#94a3b8' };
  return (
    <span
      className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider"
      style={{ background: `${info.color}18`, color: info.color, border: `1px solid ${info.color}30` }}
    >
      {info.label}
    </span>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// JobQueueMonitor Component
// ─────────────────────────────────────────────────────────────────────────────

export default function JobQueueMonitor() {
  const isOpen = useLayoutStore((s) => s.jobQueueOpen);
  const setOpen = useLayoutStore((s) => s.setJobQueueOpen);

  const [activeJobs, setActiveJobs] = useState<Map<string, JobRecord>>(new Map());
  const [pendingJobs, setPendingJobs] = useState<JobRecord[]>([]);
  const [completedJobs, setCompletedJobs] = useState<JobRecord[]>([]);
  const [liveProgress, setLiveProgress] = useState<Map<string, LiveProgress>>(new Map());

  // ── Subscribe to job events ─────────────────────────────────────────────
  useEffect(() => {
    if (!window.api) return;
    const cleanups: (() => void)[] = [];

    cleanups.push(
      window.api.onJobQueued?.((data) => {
        setPendingJobs((prev) => [...prev, {
          jobId: data.jobId,
          type: data.type,
          status: 'pending',
          percent: 0,
        }]);
      }) ?? (() => {})
    );

    cleanups.push(
      window.api.onJobStarted?.((data) => {
        setPendingJobs((prev) => prev.filter((j) => j.jobId !== data.jobId));
        setActiveJobs((prev) => {
          const next = new Map(prev);
          next.set(data.jobId, {
            jobId: data.jobId,
            type: data.type || 'unknown',
            status: 'running',
            startedAt: Date.now(),
          });
          return next;
        });
      }) ?? (() => {})
    );

    cleanups.push(
      window.api.onJobProgress?.((data) => {
        setLiveProgress((prev) => {
          const next = new Map(prev);
          next.set(data.jobId, { stage: data.stage, percent: data.percent });
          return next;
        });
        setActiveJobs((prev) => {
          const next = new Map(prev);
          const job = next.get(data.jobId);
          if (job) {
            next.set(data.jobId, { ...job, stage: data.stage, percent: data.percent });
          }
          return next;
        });
      }) ?? (() => {})
    );

    cleanups.push(
      window.api.onJobCompleted?.((data) => {
        const now = Date.now();
        setActiveJobs((prev) => {
          const next = new Map(prev);
          const job = next.get(data.jobId);
          if (job) {
            const completed: JobRecord = {
              ...job,
              status: 'completed',
              completedAt: now,
              durationMs: now - (job.startedAt ?? now),
              percent: 100,
            };
            setCompletedJobs((hist) => [completed, ...hist].slice(0, 5));
            next.delete(data.jobId);
          }
          return next;
        });
        setLiveProgress((prev) => { const n = new Map(prev); n.delete(data.jobId); return n; });
      }) ?? (() => {})
    );

    cleanups.push(
      window.api.onJobFailed?.((data) => {
        const now = Date.now();
        setActiveJobs((prev) => {
          const next = new Map(prev);
          const job = next.get(data.jobId);
          if (job) {
            const failed: JobRecord = {
              ...job,
              status: 'failed',
              completedAt: now,
              durationMs: now - (job.startedAt ?? now),
              error: data.error,
            };
            setCompletedJobs((hist) => [failed, ...hist].slice(0, 5));
            next.delete(data.jobId);
          }
          return next;
        });
        setLiveProgress((prev) => { const n = new Map(prev); n.delete(data.jobId); return n; });
      }) ?? (() => {})
    );

    return () => cleanups.forEach((fn) => fn());
  }, []);

  // Load snapshot on open
  useEffect(() => {
    if (isOpen && window.api) {
      window.api.queueSnapshot?.().then((snap) => {
        if (!snap) return;
        const activeMap = new Map<string, JobRecord>();
        snap.active.forEach((j) => activeMap.set(j.jobId, j));
        setActiveJobs(activeMap);
        setCompletedJobs(snap.history.filter((j) => j.status === 'completed' || j.status === 'failed'));
      }).catch(() => {});
    }
  }, [isOpen]);

  const totalActive = activeJobs.size + pendingJobs.length;

  if (!isOpen) return null;

  return (
    <div
      className="fixed bottom-[82px] right-4 w-80 bg-zinc-950 border border-zinc-800 rounded-xl shadow-2xl z-[9000] flex flex-col overflow-hidden"
      style={{ animation: 'slideUp 0.18s ease-out', maxHeight: 440 }}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-zinc-800 bg-zinc-900/60 shrink-0">
        <div className="flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-blue-400" />
          <span className="text-xs font-bold text-zinc-200">Job Queue</span>
          {totalActive > 0 && (
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-blue-600/20 text-blue-400 border border-blue-500/30">
              {totalActive} active
            </span>
          )}
        </div>
        <button onClick={() => setOpen(false)} className="p-1 text-zinc-600 hover:text-zinc-300 rounded transition-colors">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin">
        {/* Active jobs */}
        {activeJobs.size > 0 && (
          <div className="p-3 space-y-2 border-b border-zinc-800/80">
            <div className="text-[9px] font-bold text-zinc-500 uppercase tracking-widest">Running</div>
            {Array.from(activeJobs.values()).map((job) => {
              const progress = liveProgress.get(job.jobId);
              const percent = progress?.percent ?? job.percent ?? 0;
              const stage = progress?.stage ?? job.stage ?? 'Processing…';
              const typeInfo = JOB_TYPE_LABELS[job.type] || { label: job.type, color: '#94a3b8' };

              return (
                <div key={job.jobId} className="bg-zinc-900/60 rounded-lg p-2.5 border border-zinc-800">
                  <div className="flex items-center justify-between mb-1.5">
                    <JobTypeBadge type={job.type} />
                    <div className="flex items-center gap-1 text-[9px] text-zinc-400">
                      <Loader2 className="w-3 h-3 animate-spin" style={{ color: typeInfo.color }} />
                      <span>{percent}%</span>
                    </div>
                  </div>
                  <div className="text-[10px] text-zinc-400 mb-1.5 truncate">{stage}</div>
                  <div className="w-full bg-zinc-800 rounded-full h-1 overflow-hidden">
                    <div
                      className="h-1 rounded-full transition-all duration-300"
                      style={{ width: `${percent}%`, backgroundColor: typeInfo.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pending jobs */}
        {pendingJobs.length > 0 && (
          <div className="p-3 space-y-1.5 border-b border-zinc-800/80">
            <div className="text-[9px] font-bold text-zinc-500 uppercase tracking-widest">Queued</div>
            {pendingJobs.map((job) => (
              <div key={job.jobId} className="flex items-center justify-between py-1.5 px-2 bg-zinc-900/40 rounded">
                <JobTypeBadge type={job.type} />
                <span className="text-[9px] text-zinc-600 italic">Waiting…</span>
              </div>
            ))}
          </div>
        )}

        {/* History */}
        {completedJobs.length > 0 && (
          <div className="p-3 space-y-1.5">
            <div className="text-[9px] font-bold text-zinc-500 uppercase tracking-widest">Recent</div>
            {completedJobs.slice(0, 5).map((job) => (
              <div key={`${job.jobId}-done`} className="flex items-center justify-between py-1.5 px-2 bg-zinc-900/30 rounded">
                <div className="flex items-center gap-2">
                  {job.status === 'completed' ? (
                    <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                  ) : (
                    <XCircle className="w-3 h-3 text-rose-400 shrink-0" />
                  )}
                  <JobTypeBadge type={job.type} />
                  {job.error && (
                    <span className="text-[9px] text-rose-400 truncate max-w-[80px]" title={job.error}>{job.error}</span>
                  )}
                </div>
                {job.durationMs != null && (
                  <span className="text-[9px] font-mono text-zinc-600">{formatDuration(job.durationMs)}</span>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Empty state */}
        {activeJobs.size === 0 && pendingJobs.length === 0 && completedJobs.length === 0 && (
          <div className="flex flex-col items-center justify-center py-10 text-zinc-700">
            <Clock className="w-8 h-8 mb-2" />
            <span className="text-xs">No jobs in queue</span>
          </div>
        )}
      </div>
    </div>
  );
}
