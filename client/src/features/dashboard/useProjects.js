import { useCallback, useEffect, useRef, useState } from 'react';
import { notifyUsageChanged } from '@/components/AuthProvider';
import { dashboardApi } from './api';
import { confirmDialog, toast } from '@/components/ui/dialogs';

const POLL_INTERVAL_MS = 2000;
const ACTIVE_STATUSES = ['queued', 'extracting', 'transcribing', 'rendering'];

/** The user's projects. Re-polls while any project is still being processed. */
export function useProjects() {
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setProjects(await dashboardApi.listProjects());
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // a project that just finished (or failed) processing has used minutes: update the headers
  const activeIds = useRef(new Set());
  useEffect(() => {
    const active = new Set(projects.filter((p) => ACTIVE_STATUSES.includes(p.status)).map((p) => p.id));
    const finished = [...activeIds.current].some((id) => !active.has(id));
    activeIds.current = active;
    if (finished) notifyUsageChanged();
  }, [projects]);

  const hasActiveProjects = projects.some((p) => ACTIVE_STATUSES.includes(p.status));
  useEffect(() => {
    if (!hasActiveProjects) return;
    const poll = setInterval(refresh, POLL_INTERVAL_MS);
    return () => clearInterval(poll);
  }, [hasActiveProjects, refresh]);

  const duplicate = async (id) => {
    try {
      await dashboardApi.duplicateProject(id);
      refresh();
    } catch (e) {
      console.error(e);
    }
  };

  const remove = async (id) => {
    const sure = await confirmDialog("This project and its captions will be deleted. This can't be undone.", {
      title: 'Delete project?',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!sure) return;
    try {
      await dashboardApi.deleteProject(id);
      setProjects((prev) => prev.filter((p) => p.id !== id));
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : 'Could not delete the project');
    }
  };

  return { projects, loading, refresh, duplicate, remove };
}
