import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, MembershipSummary, Project, Task, TeamMember } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { queryKeys } from "@/lib/queryKeys";
import { filterTopLevelTasks } from "@/lib/taskListUtils";

export const WORKSPACE_LIST_STALE_TIME = 60_000;

export interface DashboardTeamStats {
  /** Canonical, explicit categories. Absent only when talking to a backend that predates the membership summary. */
  membership: MembershipSummary | null;
  // Deprecated aliases (remapped server-side); the UI uses `membership`.
  totalAssistants: number;
  availableAssistants: number | null;
  pendingVerifications: number;
  totalExecutives: number;
}

export interface DashboardTaskStats {
  totalTasks: number;
  pendingTasks: number;
  inProgressTasks: number;
  completedTasks: number;
  overdueTasks: number;
  urgentTasks: number;
  completionRate: number;
}

export interface DashboardData {
  tasks: Task[];
  /** Canonical personal view (created by me OR assigned to me), computed server-side for every role. */
  myTasks: Task[];
  myStats: DashboardTaskStats;
  teamStats: DashboardTeamStats;
  taskStats: DashboardTaskStats;
}

const emptyTeamStats: DashboardTeamStats = {
  membership: null,
  totalAssistants: 0,
  availableAssistants: 0,
  pendingVerifications: 0,
  totalExecutives: 0,
};

const computeMemberStats = (tasks: Task[]): DashboardTaskStats => {
  const total = tasks.length;
  const completed = tasks.filter((t: any) => t.status === "completed").length;
  return {
    totalTasks: total,
    pendingTasks: tasks.filter((t: any) => t.status === "pending").length,
    inProgressTasks: tasks.filter((t: any) => t.status === "in_progress").length,
    completedTasks: completed,
    overdueTasks: tasks.filter((t: any) => {
      if (!t.deadline) return false;
      return t.status !== "completed" && new Date(t.deadline).getTime() < Date.now();
    }).length,
    urgentTasks: tasks.filter((t: any) => t.priority === "urgent").length,
    completionRate: total > 0 ? Math.round((completed / total) * 100) : 0,
  };
};

const emptyStats = (): DashboardTaskStats => computeMemberStats([]);

/** Locally computed fallback with the SAME formulas as the server summary (used only when the backend predates the summary route). */
const statsFromTasks = (tasks: Task[]): DashboardTaskStats => {
  const by = (status: string) => tasks.filter((t: any) => t.status === status).length;
  const cancelled = by("cancelled");
  const completed = by("completed");
  const denominator = tasks.length - cancelled;
  return {
    totalTasks: tasks.length,
    pendingTasks: by("pending"),
    inProgressTasks: by("in_progress"),
    completedTasks: completed,
    overdueTasks: tasks.filter((t: any) => t.deadline && !["completed", "cancelled"].includes(t.status) && new Date(t.deadline).getTime() < Date.now()).length,
    urgentTasks: tasks.filter((t: any) => t.priority === "urgent" && !["completed", "cancelled"].includes(t.status)).length,
    completionRate: denominator > 0 ? Math.round((completed / denominator) * 1000) / 10 : 0,
  };
};

/** Personal metrics and list come from the SAME canonical backend population as /tasks/my (creator OR assignee). */
const fetchPersonal = async (): Promise<{ myTasks: Task[]; myStats: DashboardTaskStats }> => {
  const listPromise = api.getAllTasksCrossWorkspace({ scope: "assigned_workspace", limit: 50 });
  listPromise.catch(() => undefined); // awaited below; avoids an unhandled rejection if the summary request throws first
  // Version skew: a newer frontend can reach a backend without /tasks/my/summary (404 "Route not found"). That must degrade the
  // metrics (computed from the loaded page), never take the whole Dashboard down. Outages (503) and other errors still surface.
  const summary = await api.getMyTaskSummary().then((res) => res.data.summary).catch((error: any) => {
    if (error?.statusCode === 404) return null;
    throw error;
  });
  const listRes = await listPromise;
  const myTasks = filterTopLevelTasks(listRes.data?.tasks || []) as Task[];
  if (!summary) return { myTasks, myStats: statsFromTasks(myTasks) };
  return {
    myTasks,
    myStats: {
      totalTasks: summary.totalTasks,
      pendingTasks: summary.pendingTasks,
      inProgressTasks: summary.inProgressTasks,
      completedTasks: summary.completedTasks,
      overdueTasks: summary.overdueTasks,
      urgentTasks: summary.urgentTasks,
      completionRate: summary.completionRate,
    },
  };
};

export const fetchDashboardData = async (
  workspaceRole: string | null | undefined,
  _userId?: string
): Promise<DashboardData> => {
  const personalPromise = fetchPersonal();
  if (workspaceRole === "member") {
    const personal = await personalPromise;
    return { tasks: personal.myTasks, ...personal, teamStats: emptyTeamStats, taskStats: personal.myStats };
  }

  // The personal task list/summary and workspace dashboard summary are independent
  // authorized reads. Starting them together removes a full request waterfall.
  const [personal, response] = await Promise.all([
    personalPromise,
    api.getExecutiveDashboard(),
  ]);
  const {
    overview = { team: emptyTeamStats, tasks: emptyStats() },
    recentActivity = { tasks: [] as Task[] },
  } = (response.data || {}) as any;

  const team = overview.team || emptyTeamStats;
  const taskOverview = overview.tasks || emptyStats();

  // Filter to remove subtasks only - project tasks are workspace tasks and should appear
  const dashboardTasks = filterTopLevelTasks(recentActivity.tasks || []) as Task[];

  return {
    tasks: dashboardTasks,
    ...personal,
    teamStats: {
      membership: team.membership || null,
      totalAssistants: team.totalAssistants || 0,
      availableAssistants: team.availableAssistants ?? null,
      pendingVerifications: team.pendingVerifications || 0,
      totalExecutives: team.totalExecutives || 0,
    },
    taskStats: {
      totalTasks: taskOverview.totalTasks || 0,
      pendingTasks: taskOverview.pendingTasks || 0,
      inProgressTasks: taskOverview.inProgressTasks || 0,
      completedTasks: taskOverview.completedTasks || 0,
      overdueTasks: taskOverview.overdueTasks || 0,
      urgentTasks: taskOverview.urgentTasks || 0,
      completionRate: taskOverview.completionRate || 0,
    },
  };
};

/** Workspace-scoped dashboard query. Cached data stays visible while refreshing. */
export const useDashboardData = () => {
  const { activeCompanyId, workspaceRole, user } = useAuth();

  return useQuery({
    queryKey: queryKeys.dashboard(activeCompanyId, workspaceRole),
    queryFn: () => fetchDashboardData(workspaceRole, user?.id),
    enabled: Boolean(user),
  });
};

export const fetchProjects = async (
  customFieldColumns: string[] = [],
  workspaceId?: string | null
): Promise<Project[]> => {
  const filters = {
    ...(customFieldColumns.length ? { customFieldColumns } : {}),
    ...(workspaceId ? { workspaceId } : {}),
  };
  const res = await api.getProjects(filters);
  const response = res as {
    data?: { projects?: Project[]; items?: Project[] } | Project[];
    projects?: Project[];
  };
  if (Array.isArray(response.data)) return response.data;
  return response.data?.projects ?? response.data?.items ?? response.projects ?? [];
};

export const useProjectsQuery = (
  customFieldColumns: string[] = [],
  workspaceId?: string | null,
  enabled = true
) => {
  const { activeCompanyId, user } = useAuth();
  const requestedWorkspaceId = workspaceId === undefined ? activeCompanyId : workspaceId;
  const queryKey = customFieldColumns.length
    ? [...queryKeys.projects(requestedWorkspaceId), "custom-fields", customFieldColumns]
    : queryKeys.projects(requestedWorkspaceId);

  return useQuery({
    queryKey,
    queryFn: () => fetchProjects(customFieldColumns, requestedWorkspaceId),
    enabled: enabled && Boolean(user),
  });
};

export const fetchTeams = async (workspaceId?: string | null) => {
  const response = await api.listTeams(workspaceId || undefined);
  return response.data?.teams || [];
};

export const useTeamsQuery = (
  workspaceId?: string | null,
  enabled = true
) => {
  const { activeCompanyId, user } = useAuth();
  const requestedWorkspaceId = workspaceId === undefined ? activeCompanyId : workspaceId;

  return useQuery({
    queryKey: queryKeys.teamList(requestedWorkspaceId),
    queryFn: () => fetchTeams(requestedWorkspaceId),
    enabled: enabled && Boolean(user && requestedWorkspaceId),
    staleTime: WORKSPACE_LIST_STALE_TIME,
  });
};

export const fetchPendingVerifications = async (): Promise<TeamMember[]> => {
  const response = await api.getPendingVerifications();
  return response.data.pendingAssistants || [];
};

export const usePendingVerificationsQuery = (enabled: boolean) => {
  const { activeCompanyId, user } = useAuth();

  return useQuery({
    queryKey: queryKeys.pendingVerifications(activeCompanyId),
    queryFn: fetchPendingVerifications,
    enabled: enabled && Boolean(user),
    placeholderData: (previous) => previous,
  });
};

/** Helpers for optimistic updates on any cached task collection. */
export const useTaskCacheUpdater = () => {
  const queryClient = useQueryClient();
  const { activeCompanyId } = useAuth();

  const patchTaskEverywhere = (taskId: string, patch: Partial<Task> & Record<string, any>) => {
    queryClient.setQueriesData({ queryKey: ["dashboard"] }, (old: any) => {
      if (!old?.tasks) return old;
      const apply = (list: any[]) => list.map((t: any) => (t.id === taskId ? { ...t, ...patch } : t));
      return { ...old, tasks: apply(old.tasks), ...(Array.isArray(old.myTasks) ? { myTasks: apply(old.myTasks) } : {}) };
    });
    queryClient.setQueriesData({ queryKey: ["tasks"] }, (old: any) => {
      if (!old) return old;
      if (Array.isArray(old)) {
        return old.map((t: any) => (t.id === taskId ? { ...t, ...patch } : t));
      }
      if (Array.isArray(old?.data?.tasks)) {
        return {
          ...old,
          data: {
            ...old.data,
            tasks: old.data.tasks.map((t: any) => (t.id === taskId ? { ...t, ...patch } : t)),
          },
        };
      }
      return old;
    });
  };

  const removeTaskEverywhere = (taskId: string) => {
    queryClient.setQueriesData({ queryKey: ["dashboard"] }, (old: any) => {
      if (!old?.tasks) return old;
      return { ...old, tasks: old.tasks.filter((t: any) => t.id !== taskId), ...(Array.isArray(old.myTasks) ? { myTasks: old.myTasks.filter((t: any) => t.id !== taskId) } : {}) };
    });
    queryClient.setQueriesData({ queryKey: ["tasks"] }, (old: any) => {
      if (!old) return old;
      if (Array.isArray(old)) return old.filter((t: any) => t.id !== taskId);
      if (Array.isArray(old?.data?.tasks)) {
        return {
          ...old,
          data: { ...old.data, tasks: old.data.tasks.filter((t: any) => t.id !== taskId) },
        };
      }
      return old;
    });
  };

  const invalidateTasks = () => {
    queryClient.invalidateQueries({ queryKey: ["tasks"] });
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(activeCompanyId) as any, exact: false });
    queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    queryClient.invalidateQueries({ queryKey: ["all-tasks-cross-workspace"] });
  };

  return { patchTaskEverywhere, removeTaskEverywhere, invalidateTasks };
};
