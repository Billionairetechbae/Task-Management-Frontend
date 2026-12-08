import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const api = vi.hoisted(() => ({
  inspectWorkspaceInvite: vi.fn(),
  signupWithInvite: vi.fn(),
  acceptWorkspaceInvite: vi.fn(),
}));

vi.mock("@/lib/api", () => ({ api }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: null,
    refreshUser: vi.fn(),
    refreshWorkspaces: vi.fn().mockResolvedValue([]),
    setActiveCompanyId: vi.fn(),
    workspaces: [],
  }),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import Invite from "@/pages/Invite";

const token = "a".repeat(64);

beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
  api.inspectWorkspaceInvite.mockResolvedValue({
    data: { invite: { existingAccount: false, maskedEmail: "sm***@example.test", workspaceName: "Synthetic" } },
  });
});

afterEach(() => cleanup());

describe("normal workspace invitation token preservation", () => {
  it("parks the token as soon as the invite link is opened", async () => {
    render(
      <MemoryRouter initialEntries={[`/signup-with-invite?token=${token}`]}>
        <Routes><Route path="/signup-with-invite" element={<Invite />} /></Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(api.inspectWorkspaceInvite).toHaveBeenCalledWith(token));
    expect(sessionStorage.getItem("pending_workspace_invite")).toBe(token);
  });
});
