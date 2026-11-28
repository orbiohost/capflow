'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { adminApi, fmtDateTime } from '@/features/admin/api';
import { Button, Card, Drawer, ErrorNote, PageHeader, Select, Spinner, StatusBadge, Table } from '@/features/admin/components/ui';
import { toast } from '@/components/ui/dialogs';

export default function AdminJobsPage() {
  const [filters, setFilters] = useState({ status: '', type: '' });
  const [jobs, setJobs] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);

  const load = useCallback(async () => {
    try {
      setJobs((await adminApi.jobs(filters)).jobs);
    } catch (e) {
      setError(e.message);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  // keep the list fresh while jobs are moving
  useEffect(() => {
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [load]);

  const retry = async (job) => {
    try {
      await adminApi.retryJob(job.id);
      setOpen(null);
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <div>
      <PageHeader
        title="Jobs"
        subtitle="Transcription and render jobs across all users. Updates every 10 seconds."
        actions={
          <Button onClick={load}>
            <RefreshCw className="w-4 h-4" /> Refresh
          </Button>
        }
      />
      <ErrorNote>{error}</ErrorNote>

      <Card>
        <div className="p-4 grid grid-cols-2 sm:w-96 gap-3 border-b border-white/[0.07]">
          <Select value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
            <option value="">Any status</option>
            <option value="queued">Queued</option>
            <option value="processing">Processing</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
          </Select>
          <Select value={filters.type} onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value }))}>
            <option value="">Any type</option>
            <option value="transcription">Transcription</option>
            <option value="render">Render</option>
            <option value="translation">Translation</option>
          </Select>
        </div>
        {!jobs ? (
          <Spinner />
        ) : (
          <Table
            rows={jobs}
            onRowClick={setOpen}
            empty="No jobs match."
            columns={[
              { key: 'type', label: 'Type', render: (j) => <span className="capitalize text-white">{j.type}</span> },
              {
                key: 'project',
                label: 'Project',
                render: (j) => (
                  <div>
                    <div className="text-white/85 truncate max-w-[240px]">{j.project?.title || '—'}</div>
                    <div className="text-xs text-white/40">{j.project?.user?.email}</div>
                  </div>
                ),
              },
              { key: 'status', label: 'Status', render: (j) => <StatusBadge status={j.status} /> },
              { key: 'progress', label: 'Progress', align: 'right', render: (j) => `${Math.round(j.progress)}%` },
              { key: 'attempts', label: 'Tries', align: 'right', render: (j) => j.attempts ?? 0 },
              { key: 'createdAt', label: 'Created', render: (j) => fmtDateTime(j.createdAt) },
              {
                key: 'actions',
                label: '',
                render: (j) =>
                  j.status === 'failed' && (
                    <Button
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        retry(j);
                      }}
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Retry
                    </Button>
                  ),
              },
            ]}
          />
        )}
      </Card>

      {open && (
        <Drawer
          wide
          title={`${open.type} job`}
          onClose={() => setOpen(null)}
          footer={
            open.status !== 'processing' && (
              <Button variant="primary" onClick={() => retry(open)}>
                <RotateCcw className="w-4 h-4" /> Requeue
              </Button>
            )
          }
        >
          <div className="text-sm text-white/75 space-y-1">
            <div>
              Project: <span className="text-white">{open.project?.title}</span>
            </div>
            <div>User: {open.project?.user?.email}</div>
            <div>
              Status: <StatusBadge status={open.status} /> · {Math.round(open.progress)}% · {open.attempts ?? 0} tries
            </div>
            <div>Updated {fmtDateTime(open.updatedAt)}</div>
          </div>
          {open.errorMessage && <ErrorNote>{open.errorMessage}</ErrorNote>}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-white/40 mb-2">Log</h3>
            <pre className="text-xs text-white/75 bg-[#120f0d] border border-white/[0.07] rounded-lg p-3 whitespace-pre-wrap max-h-[50vh] overflow-y-auto">
              {open.log || 'No log.'}
            </pre>
          </div>
        </Drawer>
      )}
    </div>
  );
}
