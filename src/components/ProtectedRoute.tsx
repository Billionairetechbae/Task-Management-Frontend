import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { preserveAuthReturnPath } from '@/lib/authReturnPath';
import WorkspaceSuspended from '@/pages/WorkspaceSuspended';

interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: ('executive' | 'manager' | 'team_member')[];
}

export const ProtectedRoute = ({ children, allowedRoles }: ProtectedRouteProps) => {
  const { user, workspaceRole, loading, suspendedWorkspace, workspaces } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    const returnTo = `${location.pathname}${location.search}${location.hash}`;
    preserveAuthReturnPath(returnTo);
    return <Navigate to="/" replace state={{ returnTo }} />;
  }

  // Only allow workspace accounts
  if ((user as any)?.accountType === "admin") {
    return <Navigate to="/" replace />;
  }

  // A suspended workspace replaces every workspace page with the recovery screen (support, switch workspace, sign out).
  if (suspendedWorkspace) return <WorkspaceSuspended />;

  if (allowedRoles && workspaceRole === null) {
    if (Array.isArray(workspaces) && workspaces.length === 0 && location.pathname !== "/onboarding/workspace") {
      return <Navigate to="/onboarding/workspace" replace />;
    }
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-muted-foreground">Loading workspace permissions...</p>
      </div>
    );
  }

  const effectiveWorkspaceRole = workspaceRole === "member" ? "team_member" : workspaceRole;
  const effectiveRole = effectiveWorkspaceRole === "owner" || effectiveWorkspaceRole === "admin"
    ? "manager"
    : effectiveWorkspaceRole;

  if (allowedRoles && effectiveRole && !allowedRoles.includes(effectiveRole as any)) {
    return <Navigate to="/unauthorized" replace />;
  }

  return <>{children}</>;
};
