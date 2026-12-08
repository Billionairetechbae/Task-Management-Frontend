import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const getAllTasks = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api", () => ({ api: { getAllTasksCrossWorkspace: getAllTasks } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, activeCompanyId: "workspace-1", workspaceRole: "owner" }) }));
vi.mock("@/components/dashboard/DashboardLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/CreateTaskDialog", () => ({ default: () => null }));

import TaskWorkbench from "@/pages/TaskWorkbench";

beforeEach(() => {
  vi.clearAllMocks();
  getAllTasks.mockResolvedValue({ data: { tasks: [] }, pagination: {} });
});

afterEach(() => cleanup());

describe("TaskWorkbench entry query", () => {
  it("uses assigned_workspace for the active workspace refresh", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><TaskWorkbench /></MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(getAllTasks).toHaveBeenCalled());
    expect(getAllTasks).toHaveBeenCalledWith(expect.objectContaining({ scope: "assigned_workspace", page: 1, limit: 50 }));
  });
});
