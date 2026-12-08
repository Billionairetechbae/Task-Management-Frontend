import { createContext, useContext, useState, useEffect, ReactNode, useMemo } from 'react';
import { api, User, WorkspaceRole } from '@/lib/api';
import { clearAllQueryCache, clearWorkspaceQueryCache } from '@/lib/queryClient';


const WS_STORAGE_KEY = "workspaces_cache";

function loadCachedWorkspaces(): any[] {
  try {
    const raw = localStorage.getItem(WS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

// Keep every authentication/hydration path aligned with the workspace list
// response shape. In particular, the persisted workspace logo is nested under
// `company` in /me/workspaces, while older cached payloads may expose it flat.
export function mapWorkspaceSummary(w: any): Workspace {
  return {
    id: w.companyId || w.company?.id || w.id,
    name: w.company?.name ?? w.name ?? "Workspace",
    role: (w.role || "member") as WorkspaceRole,
    status: w.status || "active",
    isVerified: !!w.isVerified,
    logoUrl: w.company?.logoUrl ?? w.logoUrl ?? null,
    company: w.company
      ? {
          id: w.company.id,
          name: w.company.name,
          companyCode: w.company.companyCode,
          industry: w.company.industry ?? null,
          logoUrl: w.company.logoUrl ?? w.logoUrl ?? null,
        }
      : w.companyId || w.id
      ? { id: w.companyId || w.id, name: w.name ?? "Workspace", logoUrl: w.logoUrl ?? null }
      : null,
  };
}

function saveCachedWorkspaces(ws: any[]) {
  try {
    localStorage.setItem(WS_STORAGE_KEY, JSON.stringify(ws || []));
  } catch {}
}

interface Workspace {
  id: string; // companyId
  name: string; // company.name
  role: WorkspaceRole;
  status: string;
  isVerified?: boolean;
  logoUrl?: string | null;
  company?: {
    id: string;
    name: string;
    companyCode?: string;
    industry?: string | null;
    logoUrl?: string | null;
  } | null;
}
interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<{ isAdmin: boolean }>;
  loginWithGoogleToken: (token: string) => Promise<{ isAdmin: boolean }>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  refreshWorkspaces: (preferredCompanyId?: string) => Promise<Workspace[]>;
  setUser: (user: User | null) => void;
  activeCompanyId: string | null;
  activeWorkspace: Workspace | null;
  workspaceRole: WorkspaceRole | null;
  workspaces: Workspace[];
  setActiveCompanyId: (id: string | null) => void;
  /** Set when the workspace the user was working in (or their only workspace) has been suspended by Admiino. */
  suspendedWorkspace: SuspendedWorkspace | null;
  clearSuspendedWorkspace: () => void;
}

export interface SuspendedWorkspace { id: string; name: string | null; reference: string | null }

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeCompanyId, setActiveCompanyIdState] = useState<string | null>(() => {
    const stored = localStorage.getItem('activeCompanyId');
    return stored || null;
  });
  const [workspaceRole, setWorkspaceRole] = useState<WorkspaceRole | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>(loadCachedWorkspaces);
  const [suspendedWorkspace, setSuspendedWorkspace] = useState<SuspendedWorkspace | null>(null);

  // A 423 from the API means the active workspace is suspended. Drop it from the usable list so "Switch workspace" only offers live ones.
  useEffect(() => {
    const onSuspended = (event: Event) => {
      const detail = (event as CustomEvent<SuspendedWorkspace>).detail;
      if (!detail?.id) return;
      setSuspendedWorkspace(detail);
      setWorkspaces((current) => current.filter((w) => w.id !== detail.id));
    };
    // A 423 without workspace detail: only take over the screen if the workspace the user is working in is the suspended one
    // (the item may belong to another workspace; then the caller just shows its error).
    const onUnknown = () => {
      const activeId = localStorage.getItem("activeCompanyId");
      api.getSuspendedWorkspaces().then((res) => {
        const match = (res.data?.workspaces || []).find((w) => w.id === activeId);
        if (match) onSuspended(new CustomEvent("workspace:suspended", { detail: match }));
      }).catch(() => {});
    };
    window.addEventListener("workspace:suspended", onSuspended);
    window.addEventListener("workspace:suspended-unknown", onUnknown);
    return () => { window.removeEventListener("workspace:suspended", onSuspended); window.removeEventListener("workspace:suspended-unknown", onUnknown); };
  }, []);

  const mapWorkspaces = (items: any[]): Workspace[] => (Array.isArray(items) ? items : [])
    .map(mapWorkspaceSummary)
    .filter((w: Workspace) => !!w.id && w.status !== "removed");

  const activeWorkspace = useMemo(() => {
    if (!activeCompanyId) return workspaces[0] || null;
    return workspaces.find((w) => w.id === activeCompanyId) || workspaces[0] || null;
  }, [workspaces, activeCompanyId]);

  const clearAllAuthState = () => {
    setUser(null);
    setActiveCompanyIdState(null);
    setWorkspaceRole(null);
    setWorkspaces([]);
    localStorage.removeItem('auth_token');
    localStorage.removeItem('token');
    localStorage.removeItem('activeCompanyId');
    localStorage.removeItem(WS_STORAGE_KEY);
  };

  const initializeWorkspaceState = (nextUser: User | null, nextWorkspaces: Workspace[] = [], preferredCompanyId?: string) => {
    if (!nextUser) {
      clearAllAuthState();
      return;
    }

    setWorkspaces(nextWorkspaces);

    const stored = localStorage.getItem("activeCompanyId");
    const validIds = nextWorkspaces.map((w) => w.id);
    const resolved = nextWorkspaces.length === 0
      ? null
      : preferredCompanyId && validIds.includes(preferredCompanyId)
        ? preferredCompanyId
        : stored && validIds.includes(stored)
        ? stored
        : nextWorkspaces[0]?.id || null;

    if (resolved) localStorage.setItem("activeCompanyId", resolved);
    else localStorage.removeItem("activeCompanyId");

    setActiveCompanyIdState(resolved);

    // workspaceRole should come from membership role for ACTIVE workspace
    const active = nextWorkspaces.find((w) => w.id === resolved) || nextWorkspaces[0] || null;
    setWorkspaceRole(active?.role || null);
  };


  const refreshUser = async () => {
    const token =
      localStorage.getItem('auth_token') || localStorage.getItem('token');
    if (!token) {
      setLoading(false);
      return;
    }

    try {
      const response = await api.getCurrentUser();
      const fetchedUser = response.data?.user;

      // Check if user is admin account type
      if ((fetchedUser as any)?.accountType === "admin") {
        clearAllAuthState();
        return;
      }

      // Primary source: /me/workspaces
      let wsRaw: any[] = [];
      try {
        const wsRes = await api.getMyWorkspaces();
        const payload = (wsRes as any)?.data ?? {};
        wsRaw = (payload.workspaces ?? (wsRes as any)?.workspaces ?? []) as any[];
      } catch {}

      // Fallback: workspaces embedded in /auth/me or cached
      if (!Array.isArray(wsRaw) || wsRaw.length === 0) {
        const meWs = (response.data as any)?.workspaces ?? (response as any)?.workspaces ?? [];
        const cachedWs = loadCachedWorkspaces();
        const merged = [...meWs];
        cachedWs.forEach((c: any) => {
          const cId = c.id || c.companyId || c.company?.id;
          if (!merged.find((m: any) => (m.companyId || m.company?.id || m.id) === cId)) {
            merged.push(c);
          }
        });
        wsRaw = merged;
      }

      const ws: Workspace[] = (wsRaw || [])
        .map(mapWorkspaceSummary)
        .filter((w: Workspace) => !!w.id);

      saveCachedWorkspaces(ws);
      setUser(fetchedUser);
      initializeWorkspaceState(fetchedUser, ws);
    } catch (error) {
      console.error('Failed to fetch user:', error);
      clearAllAuthState();
    } finally {
      setLoading(false);
    }
  };

  const refreshWorkspaces = async (preferredCompanyId?: string): Promise<Workspace[]> => {
    const response = await api.getMyWorkspaces();
    const payload = (response as any)?.data ?? {};
    const next = mapWorkspaces(payload.workspaces ?? (response as any)?.workspaces ?? []);
    saveCachedWorkspaces(next);
    initializeWorkspaceState(user, next, preferredCompanyId);
    return next;
  };

  useEffect(() => {
    refreshUser();
  }, []);

  const loginWithGoogleToken = async (token: string): Promise<{ isAdmin: boolean }> => {
    // Save the token first
    localStorage.setItem("auth_token", token);
    localStorage.setItem("token", token);

    try {
      // Use refreshUser logic to get current user and workspaces
      const userResponse = await api.getCurrentUser();
      const fetchedUser = userResponse.data?.user;

      // Check if user is admin account type FIRST
      if ((fetchedUser as any)?.accountType === "admin") {
        clearAllAuthState();
        return { isAdmin: true };
      }

      // Primary source: /me/workspaces
      let ws: Workspace[] = [];
      try {
        const wsRes = await api.getMyWorkspaces();
        const payload = (wsRes as any)?.data ?? {};
        const wsRaw = (payload.workspaces ?? (wsRes as any)?.workspaces ?? []) as any[];
        ws = (Array.isArray(wsRaw) ? wsRaw : []).map(mapWorkspaceSummary).filter((w) => !!w.id);
      } catch {}

      // Fallback: workspaces embedded in /auth/me or cached
      if (!Array.isArray(ws) || ws.length === 0) {
        const meWs = (userResponse.data as any)?.workspaces || (userResponse as any)?.workspaces || [];
        const cachedWs = loadCachedWorkspaces();
        const merged = [...meWs];
        cachedWs.forEach((c: any) => {
          const cId = c.id || c.companyId || c.company?.id;
          if (!merged.find((m: any) => (m.companyId || m.company?.id || m.id) === cId)) {
            merged.push(c);
          }
        });
        ws = merged.map(mapWorkspaceSummary).filter((w) => !!w.id);
      }

      saveCachedWorkspaces(ws);
      setUser(fetchedUser);
      initializeWorkspaceState(fetchedUser, ws);
      return { isAdmin: false };
    } catch (error) {
      console.error("Google login failed:", error);
      clearAllAuthState();
      throw error;
    }
  };

  const login = async (email: string, password: string): Promise<{ isAdmin: boolean }> => {
    const response = await api.login({ email, password });
    const loggedInUser = response?.data?.user;

    // Check if user is admin account type FIRST, before saving ANYTHING
    if ((loggedInUser as any)?.accountType === "admin") {
      // Ensure NO auth state is saved
      clearAllAuthState();
      return { isAdmin: true };
    }

    // Now that we know it's a workspace account, save the token
    if (response.token) {
      localStorage.setItem("auth_token", response.token);
      localStorage.setItem("token", response.token);
    }

    // Normal workspace login flow
    let ws: Workspace[] = [];
    try {
      const wsRes = await api.getMyWorkspaces();
      const payload = (wsRes as any)?.data ?? {};
      const wsRaw = (payload.workspaces ?? (wsRes as any)?.workspaces ?? []) as any[];
      ws = (Array.isArray(wsRaw) ? wsRaw : []).map(mapWorkspaceSummary).filter((w) => !!w.id);
    } catch {}

    if (ws.length === 0) {
      const wsRaw = (response?.data as any)?.workspaces || (response as any)?.workspaces || [];
      ws = (Array.isArray(wsRaw) ? wsRaw : []).map(mapWorkspaceSummary).filter((w) => !!w.id);
    }

    saveCachedWorkspaces(ws);
    setUser(loggedInUser);
    initializeWorkspaceState(loggedInUser, ws);
    return { isAdmin: false };
  };


  const logout = () => {
    setSuspendedWorkspace(null);
    api.logout();
    clearAllQueryCache();
    clearAllAuthState();
  };

  const setActiveCompanyId = (id: string | null) => {
    const previous = activeCompanyId;
    setActiveCompanyIdState(id);
    if (id) {
      localStorage.setItem('activeCompanyId', id);
    } else {
      localStorage.removeItem('activeCompanyId');
    }
    const active = id ? workspaces.find((w) => w.id === id) : workspaces[0] || null;
    setWorkspaceRole(active?.role || null);
    // Never let one workspace show another workspace's cached data.
    if (previous && previous !== id) {
      clearWorkspaceQueryCache(previous);
    }
  };


  // A user whose only workspace is suspended has no usable workspace: ask the server which of theirs are suspended.
  useEffect(() => {
    if (loading || !user || workspaces.length > 0 || (user as any)?.accountType === "admin") return;
    let current = true;
    api.getSuspendedWorkspaces().then((res) => { const first = res.data?.workspaces?.[0]; if (current && first) setSuspendedWorkspace(first); }).catch(() => {});
    return () => { current = false; };
  }, [loading, user, workspaces.length]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        loginWithGoogleToken,
        logout,
        refreshUser,
        refreshWorkspaces,
        setUser,
        activeCompanyId,
        activeWorkspace,
        workspaceRole,
        workspaces,
        setActiveCompanyId,
        suspendedWorkspace,
        clearSuspendedWorkspace: () => setSuspendedWorkspace(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
