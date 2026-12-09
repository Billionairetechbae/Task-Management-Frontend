import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  role: "owner" as string | null,
  dropboxEnabled: true,
  api: {
    listConnectedStorageConnections: vi.fn(), startDropboxConnection: vi.fn(), reconnectConnectedStorage: vi.fn(), disconnectConnectedStorage: vi.fn(),
    listIntegrations: vi.fn(), getWhatsAppAccount: vi.fn(), listIntegrationActivity: vi.fn(),
  },
  toast: { success: vi.fn(), error: vi.fn() },
  google: { isConnected: false, status: { connected: false }, connectLoading: false, disconnectLoading: false, connect: vi.fn(), disconnect: vi.fn(), refresh: vi.fn() },
}));
vi.mock("@/lib/api", () => ({ api: mocks.api }));
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ workspaceRole: mocks.role, user: { id: "u1" } }) }));
vi.mock("@/hooks/use-google-integration", () => ({ default: () => ({ data: { connected: false } }) }));
vi.mock("@/hooks/useGoogleIntegration", () => ({ useGoogleIntegration: () => mocks.google }));
vi.mock("@/hooks/useWorkspaceGovernance", () => ({ useWorkspaceGovernance: () => ({ capabilities: { googleDriveEnabled: true, dropboxEnabled: mocks.dropboxEnabled, automationsEnabled: true, timeTrackingEnabled: true, memberInvitesRestricted: false, projectCreationRestricted: false, teamManagementRestricted: false, clientInvitesRestricted: false, integrationManagementRestricted: false }, settings: undefined, permitted: true, isLoading: false }) }));
vi.mock("@/components/dashboard/DashboardLayout", () => ({ default: ({ children }: any) => <div>{children}</div> }));
vi.mock("@/components/integrations/WhatsAppSettings", () => ({ WhatsAppSettings: () => null }));
vi.mock("@/components/integrations/McpConnections", () => ({
  default: () => <div data-testid="mcp-connections">AI assistant connections (MCP)</div>,
}));

import { ConnectedStorageSettings } from "@/components/integrations/ConnectedStorageSettings";
import Integrations from "@/pages/Integrations";

const connection = (extra: Record<string, unknown> = {}) => ({
  id: "conn-1", provider: "dropbox", status: "active", lastVerifiedAt: null, connectedAt: "2026-10-20T10:00:00Z", disconnectedAt: null,
  account: { name: "Ada Lovelace", email: "ada@example.test" }, scopes: [], ...extra,
});
const respond = (canManage: boolean, connections: unknown[]) => mocks.api.listConnectedStorageConnections.mockResolvedValue({ status: "success", data: { canManage, connections } });

describe("Personal Dropbox settings", () => {
  const assign = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.role = "owner";
    Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, assign, href: "http://localhost:3000/settings?tab=integrations" } });
  });

  it("a connected user sees their Dropbox account with Disconnect, and no Connect button", async () => {
    respond(true, [connection()]);
    render(<ConnectedStorageSettings />);
    expect(await screen.findByText("Connected")).toBeInTheDocument();
    expect(screen.getByTestId("dropbox-account")).toHaveTextContent("Ada Lovelace · ada@example.test");
    expect(screen.getByRole("button", { name: "Disconnect" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /connect dropbox/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reconnect" })).not.toBeInTheDocument();
  });

  it("is a personal connection: says it belongs to the user and is not shared", async () => {
    respond(true, []);
    render(<ConnectedStorageSettings />);
    expect(await screen.findByRole("heading", { name: "Dropbox" })).toBeInTheDocument();
    expect(screen.getByText(/connect your own dropbox account/i)).toBeInTheDocument();
    expect(screen.getByText(/never shared with other people/i)).toBeInTheDocument();
    expect(screen.queryByText(/workspace connected storage/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/owners and admins/i)).not.toBeInTheDocument();
  });

  it("disconnected: Connect Dropbox starts OAuth through the backend and redirects to the returned URL", async () => {
    respond(true, []);
    mocks.api.startDropboxConnection.mockResolvedValue({ status: "success", data: { authorizationUrl: "https://www.dropbox.com/oauth2/authorize?state=abc" } });
    render(<ConnectedStorageSettings />);
    expect(await screen.findByText("Disconnected")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /connect dropbox/i }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://www.dropbox.com/oauth2/authorize?state=abc"));
    expect(mocks.api.startDropboxConnection).toHaveBeenCalledTimes(1);
  });

  it("a previously disconnected record still offers Connect (not Disconnect/Reconnect)", async () => {
    respond(true, [connection({ status: "disconnected", disconnectedAt: "2026-10-21T00:00:00Z" })]);
    render(<ConnectedStorageSettings />);
    expect(await screen.findByText("Disconnected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /connect dropbox/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Disconnect" })).not.toBeInTheDocument();
  });

  it("reauth required: shows the warning and an explicit Reconnect that uses the reconnect endpoint", async () => {
    respond(true, [connection({ status: "reauth_required" })]);
    mocks.api.reconnectConnectedStorage.mockResolvedValue({ status: "success", data: { authorizationUrl: "https://www.dropbox.com/oauth2/authorize?state=re" } });
    render(<ConnectedStorageSettings />);
    expect(await screen.findByText("Reconnect required")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /connect dropbox/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reconnect" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://www.dropbox.com/oauth2/authorize?state=re"));
    expect(mocks.api.reconnectConnectedStorage).toHaveBeenCalledWith("conn-1");
    expect(mocks.api.startDropboxConnection).not.toHaveBeenCalled();
  });

  it("disconnect requires confirmation and cancelling does nothing", async () => {
    respond(true, [connection()]);
    mocks.api.disconnectConnectedStorage.mockResolvedValue({ status: "success", message: "Dropbox disconnected.", data: { providerRevoked: true } });
    render(<ConnectedStorageSettings />);
    await userEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/nothing is deleted from dropbox/i)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mocks.api.disconnectConnectedStorage).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    respond(true, [connection({ status: "disconnected" })]);
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(mocks.api.disconnectConnectedStorage).toHaveBeenCalledWith("conn-1"));
    expect(await screen.findByText("Disconnected")).toBeInTheDocument();
    expect(mocks.toast.success).toHaveBeenCalledWith("Dropbox disconnected.");
  });

  it.each(["owner", "admin", "manager", "member"])("%s gets the same personal controls: Connect when disconnected, account details + Disconnect when connected", async (role) => {
    mocks.role = role;
    respond(true, []);
    const first = render(<ConnectedStorageSettings />);
    expect(await screen.findByRole("button", { name: /connect dropbox/i })).toBeInTheDocument();
    expect(screen.queryByText(/only workspace owners/i)).not.toBeInTheDocument();
    first.unmount();
    respond(true, [connection()]);
    render(<ConnectedStorageSettings />);
    expect(await screen.findByText("Connected")).toBeInTheDocument();
    expect(screen.getByTestId("dropbox-account")).toHaveTextContent("Ada Lovelace · ada@example.test");
    expect(screen.getByRole("button", { name: "Disconnect" })).toBeInTheDocument();
    expect(screen.getByText(/your dropbox account and its other files stay private/i)).toBeInTheDocument();
  });

  it("a member whose authorisation expired sees a clear message and Reconnect", async () => {
    mocks.role = "member";
    respond(true, [connection({ status: "reauth_required" })]);
    render(<ConnectedStorageSettings />);
    expect(await screen.findByText("Reconnect required")).toBeInTheDocument();
    expect(screen.getByText(/your dropbox connection has expired or was revoked/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reconnect" })).toBeInTheDocument();
  });

  it("the workspace's Dropbox switch still applies: a disabled workspace shows the notice and no controls", async () => {
    mocks.dropboxEnabled = false;
    respond(true, []);
    render(<ConnectedStorageSettings />);
    expect(await screen.findByText(/disabled by your workspace administrator/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /connect dropbox/i })).not.toBeInTheDocument();
    mocks.dropboxEnabled = true;
  });

  it.each(["guest", null])("client/external (%s) sees nothing and the API is never called", async (role) => {
    mocks.role = role;
    const { container } = render(<ConnectedStorageSettings />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(mocks.api.listConnectedStorageConnections).not.toHaveBeenCalled();
  });

  it("reports the redirect result once and cleans the URL; failures show a safe message", async () => {
    respond(true, []);
    const replace = vi.spyOn(window.history, "replaceState").mockImplementation(() => undefined);
    window.location.href = "http://localhost:3000/settings?tab=integrations&connected_storage=error&code=account_mismatch";
    render(<ConnectedStorageSettings />);
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Dropbox was not connected", expect.objectContaining({ description: expect.stringMatching(/different Dropbox account/) })));
    expect(replace).toHaveBeenCalled();
    expect(String(replace.mock.calls[0][2])).not.toMatch(/connected_storage|code=/);
    replace.mockRestore();
  });

  it("start failure surfaces a toast and does not redirect", async () => {
    respond(true, []);
    mocks.api.startDropboxConnection.mockRejectedValue(new Error("Your Dropbox account is already connected."));
    render(<ConnectedStorageSettings />);
    await userEvent.click(await screen.findByRole("button", { name: /connect dropbox/i }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Could not start Dropbox connection", expect.objectContaining({ description: expect.stringMatching(/already connected/) })));
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("existing personal Google integration page is unchanged", () => {
  it("still renders the Google integration card alongside the personal Dropbox section", async () => {
    mocks.role = "owner";
    respond(true, []);
    mocks.api.listIntegrations.mockResolvedValue({ data: { integrations: [{ id: "google", name: "Google", available: true, connected: false }] } });
    mocks.api.getWhatsAppAccount.mockResolvedValue({ data: { connected: false } });
    mocks.api.listIntegrationActivity.mockResolvedValue({ data: [] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><Integrations embedded /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText("Google")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Integrations" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Dropbox" })).toBeInTheDocument();
    expect(mocks.api.listIntegrations).toHaveBeenCalled();
  });

  it("shows MCP connections on the direct settings integrations route when enabled", async () => {
    respond(true, []);
    mocks.api.listIntegrations.mockResolvedValue({ data: { integrations: [] } });
    mocks.api.getWhatsAppAccount.mockResolvedValue({ data: { connected: false } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter><Integrations showMcpConnections /></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId("mcp-connections")).toBeInTheDocument();
  });
});
