import { BrowserWindow } from 'electron';
import PQueue from 'p-queue';

const queue = new PQueue({ concurrency: 1 });

let mainWindow: BrowserWindow | null = null;

export function setMainWindow(win: BrowserWindow) {
  mainWindow = win;
}

function broadcast(event: string, payload: object) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(event, payload);
  }
}

export interface ExportJob {
  jobId: string;
  type: 'export' | 'autoedit' | 'transcribe' | 'broll' | 'denoise' | 'tts' | 'model-download';
  payload: unknown;
  handler: (job: ExportJob, broadcast: (event: string, data: object) => void) => Promise<unknown>;
}

// ─── Job History Ring Buffer ──────────────────────────────────────────────────

export interface JobRecord {
  jobId: string;
  type: ExportJob['type'];
  status: 'pending' | 'running' | 'completed' | 'failed';
  stage?: string;
  percent?: number;
  startedAt?: number;
  completedAt?: number;
  durationMs?: number;
  error?: string;
}

const MAX_HISTORY = 20;
const jobHistory: JobRecord[] = [];
const activeJobs = new Map<string, JobRecord>();

function upsertHistory(record: JobRecord) {
  const existing = jobHistory.findIndex((j) => j.jobId === record.jobId);
  if (existing >= 0) {
    jobHistory[existing] = record;
  } else {
    jobHistory.unshift(record);
    if (jobHistory.length > MAX_HISTORY) jobHistory.pop();
  }
}

export function getJobHistory(): JobRecord[] {
  return [...jobHistory];
}

export function getActiveJobs(): JobRecord[] {
  return Array.from(activeJobs.values());
}

export function getQueueSnapshot(): {
  pending: number;
  active: JobRecord[];
  history: JobRecord[];
} {
  return {
    pending: queue.size,
    active: getActiveJobs(),
    history: getJobHistory().slice(0, 5),
  };
}

// ─── Enqueue ─────────────────────────────────────────────────────────────────

/**
 * Fire-and-forget enqueue: registers the job, starts it on the queue,
 * and returns { jobId } IMMEDIATELY without blocking the caller.
 * Progress / completion events are broadcast via `job:progress`, `job:completed`, `job:failed`.
 */
export function enqueueAsync(job: ExportJob): { jobId: string } {
  const record: JobRecord = {
    jobId: job.jobId,
    type: job.type,
    status: 'pending',
    percent: 0,
  };
  jobHistory.unshift(record);
  if (jobHistory.length > MAX_HISTORY) jobHistory.pop();

  broadcast('job:queued', { jobId: job.jobId, type: job.type });

  // Intentionally NOT awaited — fire into the queue and return immediately
  queue.add(async () => {
    record.status = 'running';
    record.startedAt = Date.now();
    activeJobs.set(job.jobId, record);
    broadcast('job:started', { jobId: job.jobId });
    try {
      const result = await job.handler(job, (event, data) => {
        if (event === 'job:progress') {
          const d = data as any;
          record.stage = d.stage;
          record.percent = d.percent ?? d.pct;
          activeJobs.set(job.jobId, record);
        }
        broadcast(event, data);
      });
      record.status = 'completed';
      record.completedAt = Date.now();
      record.durationMs = record.completedAt - (record.startedAt ?? record.completedAt);
      record.percent = 100;
      upsertHistory(record);
      activeJobs.delete(job.jobId);
      broadcast('job:completed', { jobId: job.jobId, result });
    } catch (err: any) {
      record.status = 'failed';
      record.completedAt = Date.now();
      record.durationMs = record.completedAt - (record.startedAt ?? record.completedAt);
      record.error = err.message;
      upsertHistory(record);
      activeJobs.delete(job.jobId);
      broadcast('job:failed', { jobId: job.jobId, error: err.message });
    }
  }).catch(() => { /* errors surfaced via job:failed broadcast */ });

  return { jobId: job.jobId };
}


export function enqueue(job: ExportJob): Promise<unknown> {
  const record: JobRecord = {
    jobId: job.jobId,
    type: job.type,
    status: 'pending',
    percent: 0,
  };
  jobHistory.unshift(record);
  if (jobHistory.length > MAX_HISTORY) jobHistory.pop();

  broadcast('job:queued', { jobId: job.jobId, type: job.type });

  return queue.add(async () => {
    record.status = 'running';
    record.startedAt = Date.now();
    activeJobs.set(job.jobId, record);
    broadcast('job:started', { jobId: job.jobId });
    try {
      const result = await job.handler(job, (event, data) => {
        // Track progress in record
        if (event === 'job:progress') {
          const d = data as any;
          record.stage = d.stage;
          record.percent = d.percent;
          activeJobs.set(job.jobId, record);
        }
        broadcast(event, data);
      });
      record.status = 'completed';
      record.completedAt = Date.now();
      record.durationMs = record.completedAt - (record.startedAt ?? record.completedAt);
      record.percent = 100;
      upsertHistory(record);
      activeJobs.delete(job.jobId);
      broadcast('job:completed', { jobId: job.jobId, result });
      return result;
    } catch (err: any) {
      record.status = 'failed';
      record.completedAt = Date.now();
      record.durationMs = record.completedAt - (record.startedAt ?? record.completedAt);
      record.error = err.message;
      upsertHistory(record);
      activeJobs.delete(job.jobId);
      broadcast('job:failed', { jobId: job.jobId, error: err.message });
      throw err;
    }
  });
}

export function getQueueSize(): number {
  return queue.size + queue.pending;
}
