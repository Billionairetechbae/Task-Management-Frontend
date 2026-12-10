import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const h = vi.hoisted(() => ({
  get: vi.fn(),
  watch: vi.fn(),
  unwatch: vi.fn(),
  toast: vi.fn(),
  user: { id: "u1" },
}));

vi.mock("@/lib/api", () => ({
  api: {
    getTaskWatchers: h.get,
    watchTask: h.watch,
    unwatchTask: h.unwatch,
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: h.toast }) }));

import TaskWatcherSection from "@/components/tasks/TaskWatcherSection";
import type { TaskWatcher } from "@/lib/api";

const watcher = (userId: string, firstName: string): TaskWatcher => ({
  userId,
  user: { id: userId, firstName, lastName: "User" },
});

const renderSection = (props: {
  taskId: string;
  initialWatcherCount?: number;
  initialIsWatching?: boolean;
  initialRecentWatchers?: TaskWatcher[];
  onChanged?: (next: { watcherCount: number; isWatching: boolean; recentWatchers: TaskWatcher[] }) => void;
}) => render(<TaskWatcherSection {...props} />);

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  h.user = { id: "u1" };
  h.get.mockResolvedValue({ data: { watchers: [] } });
  h.watch.mockResolvedValue({});
  h.unwatch.mockResolvedValue({});
});

describe("TaskWatcherSection", () => {
  it("renders the task-detail watcher summary without fetching the watcher list on mount", () => {
    renderSection({
      taskId: "t1",
      initialWatcherCount: 2,
      initialIsWatching: true,
      initialRecentWatchers: [watcher("u1", "Current"), watcher("u2", "Recent")],
    });

    expect(screen.getByText("2 watcher(s)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unwatch" })).toBeInTheDocument();
    expect(screen.getByText("CU")).toBeInTheDocument();
    expect(screen.getByText("RU")).toBeInTheDocument();
    expect(h.get).not.toHaveBeenCalled();
  });

  it("refreshes the watcher summary only when Refresh is requested", async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    h.get.mockResolvedValue({ data: { watchers: [watcher("u1", "Current"), watcher("u2", "Recent")] } });
    renderSection({ taskId: "t1", initialRecentWatchers: [], onChanged });

    await user.click(screen.getByRole("button", { name: "Refresh" }));

    await waitFor(() => expect(h.get).toHaveBeenCalledWith("t1"));
    expect(await screen.findByText("2 watcher(s)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unwatch" })).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalledWith({
      watcherCount: 2,
      isWatching: true,
      recentWatchers: [watcher("u1", "Current"), watcher("u2", "Recent")],
    });
  });

  it("refreshes after watching and unwatching", async () => {
    const user = userEvent.setup();
    const currentWatcher = watcher("u1", "Current");
    const otherWatcher = watcher("u2", "Other");
    h.get
      .mockResolvedValueOnce({ data: { watchers: [currentWatcher, otherWatcher] } })
      .mockResolvedValueOnce({ data: { watchers: [otherWatcher] } });

    const view = renderSection({ taskId: "t1", initialWatcherCount: 1, initialRecentWatchers: [] });
    await user.click(screen.getByRole("button", { name: "Watch" }));
    await waitFor(() => expect(h.watch).toHaveBeenCalledWith("t1"));
    expect(await screen.findByText("2 watcher(s)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unwatch" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Unwatch" }));
    await waitFor(() => expect(h.unwatch).toHaveBeenCalledWith("t1"));
    expect(await screen.findByText("1 watcher(s)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Watch" })).toBeInTheDocument();
    expect(h.get).toHaveBeenNthCalledWith(1, "t1");
    expect(h.get).toHaveBeenNthCalledWith(2, "t1");
    view.unmount();
  });

  it("uses the new task's watcher summary when switching tasks without fetching either list", async () => {
    const view = renderSection({
      taskId: "t1",
      initialWatcherCount: 2,
      initialIsWatching: false,
      initialRecentWatchers: [watcher("u2", "First")],
    });

    view.rerender(
      <TaskWatcherSection
        taskId="t2"
        initialWatcherCount={5}
        initialIsWatching
        initialRecentWatchers={[watcher("u1", "Second")]}
      />,
    );

    await waitFor(() => expect(screen.getByText("5 watcher(s)")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Unwatch" })).toBeInTheDocument();
    expect(screen.getByText("SU")).toBeInTheDocument();
    expect(screen.queryByText("FU")).not.toBeInTheDocument();
    expect(h.get).not.toHaveBeenCalled();
  });
});
