import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  activeCompanyId: "workspace-1",
  user: { id: "user-1" },
  getProjects: vi.fn(),
  listTeams: vi.fn(),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ activeCompanyId: state.activeCompanyId, user: state.user }),
}));
vi.mock("@/lib/api", () => ({
  api: {
    getProjects: state.getProjects,
    listTeams: state.listTeams,
  },
}));

import { fetchProjects, useProjectsQuery, useTeamsQuery, WORKSPACE_LIST_STALE_TIME } from "@/hooks/useCoreQueries";
import { useRealtimeCacheSync } from "@/hooks/useRealtimeCacheSync";
import { queryKeys } from "@/lib/queryKeys";
import { websocketService, type WebSocketHandler } from "@/lib/websocket";

const createClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: WORKSPACE_LIST_STALE_TIME } } });

const wrapperFor = (client: QueryClient) =>
  ({ children }: { children: React.ReactNode }) =>
    <QueryClientProvider client={client}>{children}</QueryClientProvider>;

describe("shared workspace list queries", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    state.activeCompanyId = "workspace-1";
    state.getProjects.mockResolvedValue({
      data: { projects: [{ id: "project-1", name: "Launch" }] },
    });
    state.listTeams.mockImplementation(async (workspaceId: string) => ({
      data: { teams: [{ id: `team-${workspaceId}`, name: "Marketing" }] },
    }));
  });

  it("reuses the bootstrap Projects result on the page query", async () => {
    const client = createClient();
    await client.prefetchQuery({
      queryKey: queryKeys.projects("workspace-1"),
      queryFn: () => fetchProjects(),
      staleTime: 60_000,
    });

    const { result } = renderHook(() => useProjectsQuery(), {
      wrapper: wrapperFor(client),
    });

    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(state.getProjects).toHaveBeenCalledTimes(1);
  });

  it("deduplicates simultaneous Teams consumers and keeps results workspace-scoped", async () => {
    const client = createClient();
    const wrapper = wrapperFor(client);
    const firstConsumers = renderHook(
      () => [useTeamsQuery(), useTeamsQuery()] as const,
      { wrapper }
    );

    await waitFor(() => expect(firstConsumers.result.current[0].data?.[0]?.id).toBe("team-workspace-1"));
    expect(state.listTeams).toHaveBeenCalledTimes(1);
    firstConsumers.unmount();

    const consumerAfterNavigation = renderHook(() => useTeamsQuery(), { wrapper });
    await waitFor(() => expect(consumerAfterNavigation.result.current.data?.[0]?.id).toBe("team-workspace-1"));
    expect(state.listTeams).toHaveBeenCalledTimes(1);

    await act(async () => {
      state.activeCompanyId = "workspace-2";
      consumerAfterNavigation.rerender();
    });

    await waitFor(() => expect(consumerAfterNavigation.result.current.data?.[0]?.id).toBe("team-workspace-2"));
    expect(state.listTeams.mock.calls.map(([workspaceId]) => workspaceId)).toEqual([
      "workspace-1",
      "workspace-2",
    ]);
    consumerAfterNavigation.unmount();
  });

  it("refreshes canonical list caches after project and membership realtime changes", async () => {
    const client = createClient();
    const handlers = new Map<string, WebSocketHandler>();
    vi.spyOn(websocketService, "on").mockImplementation((event, handler) => {
      handlers.set(event, handler);
    });
    vi.spyOn(websocketService, "off").mockImplementation(() => {});
    const { result } = renderHook(() => {
      const projects = useProjectsQuery();
      const teams = useTeamsQuery();
      useRealtimeCacheSync(true);
      return { projects, teams };
    }, { wrapper: wrapperFor(client) });

    await waitFor(() => {
      expect(result.current.projects.data).toHaveLength(1);
      expect(result.current.teams.data).toHaveLength(1);
    });

    await act(async () => {
      handlers.get("project_updated")?.({ type: "project_updated", companyId: "workspace-1" });
    });
    await waitFor(() => expect(state.getProjects).toHaveBeenCalledTimes(2));

    await act(async () => {
      handlers.get("workspace_membership_changed")?.({ type: "workspace_membership_changed", companyId: "workspace-1" });
    });
    await waitFor(() => expect(state.listTeams).toHaveBeenCalledTimes(2));
  });

  it("invalidates only the updated task's custom fields", async () => {
    const client = createClient();
    const handlers = new Map<string, WebSocketHandler>();
    vi.spyOn(websocketService, "on").mockImplementation((event, handler) => {
      handlers.set(event, handler);
    });
    vi.spyOn(websocketService, "off").mockImplementation(() => {});
    const taskOneFields = vi.fn().mockResolvedValue({ values: [] });
    const taskTwoFields = vi.fn().mockResolvedValue({ values: [] });

    renderHook(() => {
      useRealtimeCacheSync(true);
      const taskOne = useQuery({
        queryKey: ["task-custom-fields", "task", "task-1"],
        queryFn: taskOneFields,
      });
      const taskTwo = useQuery({
        queryKey: ["task-custom-fields", "task", "task-2"],
        queryFn: taskTwoFields,
      });
      return { taskOne, taskTwo };
    }, { wrapper: wrapperFor(client) });

    await waitFor(() => {
      expect(taskOneFields).toHaveBeenCalledTimes(1);
      expect(taskTwoFields).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      handlers.get("task_updated")?.({ type: "task_updated", task: { id: "task-1" } });
    });

    await waitFor(() => expect(taskOneFields).toHaveBeenCalledTimes(2));
    expect(taskTwoFields).toHaveBeenCalledTimes(1);
  });
});
