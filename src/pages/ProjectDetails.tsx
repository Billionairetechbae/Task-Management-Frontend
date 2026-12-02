import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ConnectedStorageAttachmentsSection } from "@/components/connectedStorage/ConnectedStorageAttachmentsSection";
import type { ConnectedStorageAttachment } from "@/lib/api";
import DashboardLayout from "@/components/dashboard/DashboardLayout";
import ClientViewShareButton from "@/components/ClientViewShareButton";
import ExternalShareDialog from "@/components/external/ExternalShareDialog";
import ClientCommentsPanel from "@/components/external/ClientCommentsPanel";
import { Dialog as ClientCommentsDialog, DialogContent as ClientCommentsDialogContent, DialogHeader as ClientCommentsDialogHeader, DialogTitle as ClientCommentsDialogTitle } from "@/components/ui/dialog";
import {
  api,
  ApiError,
  Project,
  ProjectChecklist,
  ProjectInvite,
  ProjectStatus,
  OrganizationAuditEvent,
} from "@/lib/api";
import { PROJECT_STATUS_OPTIONS } from "@/lib/projectStatus";
import { useToast } from "@/hooks/use-toast";
import { viewportAtLeastRem } from "@/hooks/use-viewport-width";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Collapsible,
  CollapsibleContent,
} from "@/components/ui/collapsible";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import ProjectMiniSidebar from "@/components/projects/ProjectMiniSidebar";
import ProjectLogoUploader from "@/components/projects/ProjectLogoUploader";
import EditProjectDrawer from "@/components/projects/EditProjectDrawer";
import CreateProjectTaskDialog from "@/components/projects/CreateProjectTaskDialog";
import CustomFieldValueDisplay from "@/components/customFields/CustomFieldValueDisplay";
import ProjectTimeSummary from "@/components/time/ProjectTimeSummary";
import CreateChecklistDialog from "@/components/projects/CreateChecklistDialog";
import ProjectFilesManager from "@/components/projects/ProjectFilesManager";
import KanbanBoard from "@/components/projects/KanbanBoard";
import TaskEditDrawer from "@/components/dashboard/TaskEditDrawer";
import {
  getStatusBadgeClass,
  getPriorityBadgeClass,
  getStatusDisplay,
  getPriorityDisplay,
} from "@/components/dashboard/TaskComponents";
import { filterTopLevelTasks } from "@/lib/taskListUtils";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import {
  Loader2,
  Info,
  Plus,
  Pencil,
  Trash2,
  Calendar,
  FolderOpen,
  UserPlus,
  Save,
  X,
  Users,
  ClipboardList,
  ListChecks,
  Settings,
  ChevronDown,
  ChevronRight,
  MoreHorizontal,
  Eye,
  Mail,
  RefreshCw,
  XCircle,
  ChevronsLeft,
  ChevronsRight,
  ChevronLeft,
  Activity,
  LayoutList,
  Kanban,
  Lock,
  KeyRound,
  Search,
} from "lucide-react";
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/components/ui/resizable";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkspaceSettings } from "@/hooks/useWorkspaceSettings";
import { queryKeys } from "@/lib/queryKeys";
import { captureProjectDetailInconsistency } from "@/lib/sentry";
import BlockedBadge from "@/components/tasks/BlockedBadge";

type MemberRow = {
  id: string;
  userId: string;
  role: string;
  status: string;
  firstName: string;
  lastName: string;
  email: string;
};

const PROJECT_TASK_ACCESS_PERMISSION = "create_project_tasks" as const;

export default function ProjectDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const workspaceFromRoute = new URLSearchParams(location.search).get("workspace");
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { workspaceRole, activeCompanyId, setActiveCompanyId, user: authUser } = useAuth();
  const { canPerformRoleOperation } = useWorkspaceSettings();

  const [isDesktopLayout, setIsDesktopLayout] = useState<boolean>(
    typeof window !== "undefined" ? viewportAtLeastRem(64) : true
  );

  useEffect(() => {
    const mql = window.matchMedia("(min-width: 64rem)");
    const onChange = () => setIsDesktopLayout(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  const [loading, setLoading] = useState(true);
  const [project, setProject] = useState<Project | null>(null);
  const [loadError, setLoadError] = useState<"not_found" | "forbidden" | "network" | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [invites, setInvites] = useState<ProjectInvite[]>([]);
  const [checklists, setChecklists] = useState<ProjectChecklist[]>([]);
  const [projectActivity, setProjectActivity] = useState<OrganizationAuditEvent[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [connectedStorageAttachments, setConnectedStorageAttachments] = useState<ConnectedStorageAttachment[] | undefined>(undefined);
  const [tasks, setTasks] = useState<any[]>([]);
  const [externalShareOpen, setExternalShareOpen] = useState(false);
  const [clientCommentsOpen, setClientCommentsOpen] = useState(false);

  const [isLogoOpen, setIsLogoOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isCreateTaskOpen, setIsCreateTaskOpen] = useState(false);
  const [isCreateChecklistOpen, setIsCreateChecklistOpen] = useState(false);
  const [taskEditDrawerOpen, setTaskEditDrawerOpen] = useState(false);
  const [taskEditDrawerId, setTaskEditDrawerId] = useState<string | null>(null);
  const [memberEmail, setMemberEmail] = useState("");
  const [inviting, setInviting] = useState(false);

  // Direct member addition from workspace
  const [workspaceMembers, setWorkspaceMembers] = useState<any[]>([]);
  const [showAddMemberDialog, setShowAddMemberDialog] = useState(false);
  const [selectedWorkspaceMemberId, setSelectedWorkspaceMemberId] = useState("");
  const [selectedMemberRole, setSelectedMemberRole] = useState<"admin" | "member" | "viewer">("member");
  const [addingDirectMember, setAddingDirectMember] = useState(false);

  const [taskView, setTaskView] = useState<"table" | "kanban">("table");
  const [taskPage, setTaskPage] = useState(1);
  const [taskSearch, setTaskSearch] = useState("");
  const [taskStatusFilter, setTaskStatusFilter] = useState("all");
  const tasksPerPage = 10;

  const [descExpanded, setDescExpanded] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
  const [accessReason, setAccessReason] = useState("");
  const [accessSubmitting, setAccessSubmitting] = useState(false);
  const [pendingAccessRequests, setPendingAccessRequests] = useState<any[]>([]);

  const [openPanels, setOpenPanels] = useState({
    overview: true,
    tasks: true,
    checklists: true,
    members: true,
    settings: false,
  });

  const [settingsForm, setSettingsForm] = useState({
    name: "",
    description: "",
    status: "active" as ProjectStatus,
    startDate: "",
    endDate: "",
  });

  const [savingSettings, setSavingSettings] = useState(false);

  const canCreateProjectTask = canPerformRoleOperation(
    "create_project_tasks",
    workspaceRole
  );

  const hasProjectViewFilter =
    (workspaceRole === "admin" ||
      workspaceRole === "manager" ||
      workspaceRole === "member") &&
    !canPerformRoleOperation("view_all_projects", workspaceRole);

  const canRequestProjectTaskAccess =
    workspaceRole === "member" && !canCreateProjectTask;

  const hasPendingProjectTaskAccessRequest = pendingAccessRequests.some(
    (request) =>
      request.permissionKey === PROJECT_TASK_ACCESS_PERMISSION &&
      request.status === "pending"
  );

  const togglePanel = (key: keyof typeof openPanels) => {
    setOpenPanels((p) => ({ ...p, [key]: !p[key] }));
  };

  useEffect(() => {
    if (id) localStorage.setItem("lastProjectId", id);
  }, [id]);

  const loadProjects = async () => {
    try {
      const res = await api.getProjects();
      const arr =
        (res as any)?.data?.projects ||
        (res as any)?.projects ||
        (res as any)?.data ||
        [];
      setProjects(Array.isArray(arr) ? arr : []);
    } catch {
      // ignore
    }
  };

  const loadProject = async () => {
    if (!id) return;
    const workspaceFromRoute = new URLSearchParams(location.search).get("workspace");
    const workspaceId = workspaceFromRoute || activeCompanyId;

    try {
      setLoadError(null);
      const res = await api.getProjectById(id, workspaceId);
      const p = (res as any)?.data?.project || (res as any)?.data;

      setProject(p || null);
      setConnectedStorageAttachments((res as any)?.data?.connectedStorageAttachments);

      if (p) {
        setSettingsForm({
          name: p.name || "",
          description: p.description || "",
          status: p.status || "active",
          startDate: p.startDate ? p.startDate.slice(0, 10) : "",
          endDate: p.endDate ? p.endDate.slice(0, 10) : "",
        });
      }
    } catch (err: any) {
      const listedProject = (queryClient.getQueryData<Project[]>(queryKeys.projects(workspaceId)) || []).some((item) => item.id === id);
      const isKnownListInconsistency = err instanceof ApiError && err.statusCode === 404 && listedProject;
      if (isKnownListInconsistency) {
        captureProjectDetailInconsistency({ projectId: id, workspaceId: workspaceId || null, route: location.pathname });
      }
      const errorKind = isKnownListInconsistency
        ? "network"
        : err instanceof ApiError && err.statusCode === 404
        ? "not_found"
        : err instanceof ApiError && err.statusCode === 403
          ? "forbidden"
          : "network";
      setLoadError(errorKind);
      toast({
        title: "Failed to load project",
        description: errorKind === "forbidden"
          ? "You do not have access to this project."
          : errorKind === "not_found"
            ? "This project no longer exists."
            : "Could not load project. Try again.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const loadMembers = async () => {
    if (!id) return;

    try {
      const res = await api.getProjectMembers(id);
      const data = (res as any)?.data || {};

      setMembers(Array.isArray(data.members) ? data.members : []);
      setInvites(Array.isArray(data.invites) ? data.invites : []);
    } catch {
      // ignore
    }
  };

  const loadTasks = async () => {
    if (!id) return;

    try {
      const res = await api.getProjectTasks(id);
      const data = (res as any)?.data;
      const raw = Array.isArray(data) ? data : (data as any)?.tasks || [];

      setTasks(filterTopLevelTasks(raw));
    } catch {
      // ignore
    }
  };

  const loadChecklists = async () => {
    if (!id) return;

    try {
      const res = await api.getProjectChecklists(id);
      const data = (res as any)?.data;

      setChecklists(
        Array.isArray(data) ? data : (data as any)?.checklists || []
      );
    } catch {
      // ignore
    }
  };

  const loadProjectActivity = async () => {
    if (!id) return;
    setActivityLoading(true);
    try {
      const response = await api.getOrganizationAuditEvents({ projectId: id, page: 1, limit: 8 });
      setProjectActivity(response.data.events);
    } catch (error: any) {
      toast({ title: "Could not load project activity", description: error?.message || "Please try again.", variant: "destructive" });
    } finally {
      setActivityLoading(false);
    }
  };

  const loadPendingAccessRequests = async () => {
    try {
      if (workspaceRole !== "member") {
        setPendingAccessRequests([]);
        return;
      }

      const res = await api.listAccessRequests({ status: "pending" });
      const requests = (res as any)?.data?.requests || [];

      setPendingAccessRequests(Array.isArray(requests) ? requests : []);
    } catch {
      setPendingAccessRequests([]);
    }
  };

  const refreshAll = () => {
    loadProject();
    loadMembers();
    loadTasks();
    loadChecklists();
    loadProjectActivity();
    loadPendingAccessRequests();
  };

  const handleOpenTaskEdit = (taskId: string) => {
    setTaskEditDrawerId(taskId);
    setTaskEditDrawerOpen(true);
  };

  const handleTaskUpdated = (updatedTask: any) => {
    setTasks((prev) => prev.map((t) => t.id === updatedTask.id ? updatedTask : t));
    void loadProjectActivity();
  };

  const handleTaskDeleted = (taskId: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    setTaskEditDrawerOpen(false);
    void loadProjectActivity();
  };

  useEffect(() => {
    loadProjects();
  }, []);

  useEffect(() => {
    if (workspaceFromRoute && workspaceFromRoute !== activeCompanyId) setActiveCompanyId(workspaceFromRoute);
    setLoading(true);
    setTaskPage(1);
    refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, workspaceRole, activeCompanyId, workspaceFromRoute]);

  const addMember = async () => {
    if (!id || !memberEmail.trim()) return;

    try {
      setInviting(true);

      await api.inviteMembersByEmail(id, [memberEmail.trim()]);

      setMemberEmail("");
      await loadMembers();

      toast({ title: "Invitation sent" });
      void loadProjectActivity();
    } catch (err: any) {
      toast({
        title: "Invite failed",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setInviting(false);
    }
  };

  const removeMember = async (userId: string) => {
    if (!id) return;

    try {
      await api.removeProjectMember(id, userId);
      await loadMembers();

      toast({ title: "Member removed" });
      void loadProjectActivity();
    } catch (err: any) {
      toast({
        title: "Remove failed",
        description: err.message,
        variant: "destructive",
      });
    }
  };

  const revokeInvite = async (inviteId: string) => {
    if (!id) return;

    try {
      await api.revokeProjectInvite(id, inviteId);
      await loadMembers();

      toast({ title: "Invite revoked" });
      void loadProjectActivity();
    } catch (err: any) {
      toast({
        title: "Revoke failed",
        description: err.message,
        variant: "destructive",
      });
    }
  };

  const resendInvite = async (inviteId: string) => {
    if (!id) return;

    try {
      await api.resendProjectInvite(id, inviteId);
      toast({ title: "Invite resent" });
    } catch (err: any) {
      toast({
        title: "Resend failed",
        description: err.message,
        variant: "destructive",
      });
    }
  };

  const loadWorkspaceMembers = async () => {
    try {
      const res = await api.getCompanyTeam();
      const data = (res as any)?.data || {};
      const list = Array.isArray(data.members) ? data.members : Array.isArray(data.team_members) ? data.team_members : [];
      
      // Filter out already-added members AND the project owner (cannot be re-added)
      const existingMemberIds = new Set(members.map(m => m.userId));
      const ownerIds = new Set(members.filter(m => m.role === "owner").map(m => m.userId));
      const available = list.filter(
        (m: any) => m.isVerified && !existingMemberIds.has(m.userId) && !ownerIds.has(m.userId)
      );
      
      setWorkspaceMembers(available);
    } catch (err: any) {
      toast({ title: "Error", description: "Failed to load workspace members", variant: "destructive" });
    }
  };

  const addDirectMember = async () => {
    if (!id || !selectedWorkspaceMemberId) return;

    try {
      setAddingDirectMember(true);
      await api.addProjectMemberDirect(id, selectedWorkspaceMemberId, selectedMemberRole as "admin" | "member" | "viewer");
      
      setShowAddMemberDialog(false);
      setSelectedWorkspaceMemberId("");
      setSelectedMemberRole("member");
      
      await loadMembers();
      toast({ title: "Member added" });
      void loadProjectActivity();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setAddingDirectMember(false);
    }
  };

  const updateMemberRole = async (userId: string, newRole: "admin" | "member" | "viewer") => {
    if (!id) return;

    try {
      await api.updateProjectMemberRole(id, userId, newRole);
      await loadMembers();
      toast({ title: "Role updated" });
      void loadProjectActivity();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const handleToggleItem = async (
    checklistId: string,
    itemId: string,
    isCompleted: boolean
  ) => {
    if (!id) return;

    setChecklists((prev) =>
      prev.map((cl) =>
        cl.id === checklistId
          ? {
              ...cl,
              items: cl.items?.map((it) =>
                it.id === itemId ? { ...it, isCompleted } : it
              ),
            }
          : cl
      )
    );

    try {
      await api.updateChecklistItem(id, checklistId, itemId, { isCompleted });
    } catch {
      loadChecklists();
      toast({ title: "Update failed", variant: "destructive" });
    }
  };

  const handleDeleteChecklistItem = async (
    checklistId: string,
    itemId: string
  ) => {
    if (!id) return;

    try {
      await api.deleteChecklistItem(id, checklistId, itemId);

      setChecklists((prev) =>
        prev.map((cl) =>
          cl.id === checklistId
            ? {
                ...cl,
                items: cl.items?.filter((it) => it.id !== itemId),
              }
            : cl
        )
      );
    } catch {
      toast({ title: "Delete failed", variant: "destructive" });
    }
  };

  const handleDeleteChecklist = async (checklistId: string) => {
    if (!id) return;

    try {
      await api.deleteProjectChecklist(id, checklistId);
      setChecklists((prev) => prev.filter((cl) => cl.id !== checklistId));

      toast({ title: "Checklist deleted" });
    } catch {
      toast({ title: "Delete failed", variant: "destructive" });
    }
  };

  const saveSettings = async () => {
    if (!id) return;

    const unfinishedTasks = tasks.filter((task) => !["completed", "cancelled"].includes(task.status)).length;
    if (
      settingsForm.status === "completed" &&
      project?.status !== "completed" &&
      unfinishedTasks > 0 &&
      !window.confirm(`This project has ${unfinishedTasks} unfinished task${unfinishedTasks === 1 ? "" : "s"}. Marking the project Completed will not change their task statuses. Continue?`)
    ) return;

    try {
      setSavingSettings(true);

      const response = await api.updateProject(id, {
        name: settingsForm.name,
        description: settingsForm.description,
        status: settingsForm.status,
        startDate: settingsForm.startDate || null,
        endDate: settingsForm.endDate || null,
      });

      const updatedProject = response.data?.project;
      if (updatedProject) {
        setProject(updatedProject);
        setSettingsForm((current) => ({ ...current, status: updatedProject.status }));
      } else {
        await loadProject();
      }
      await queryClient.invalidateQueries({ queryKey: ["projects", activeCompanyId] });
      toast({ title: "Project updated" });
      void loadProjectActivity();
    } catch (err: any) {
      toast({
        title: "Update failed",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleLogoUpdated = (newUrl: string | null) => {
    if (project) setProject({ ...project, logoUrl: newUrl });
  };

  const submitAccessRequest = async () => {
    try {
      setAccessSubmitting(true);

      await api.createAccessRequest({
        permissionKey: PROJECT_TASK_ACCESS_PERMISSION,
        reason: accessReason.trim() || undefined,
      });

      toast({
        title: "Access request sent",
        description: "An admin will review your request.",
      });

      setAccessOpen(false);
      setAccessReason("");
      await loadPendingAccessRequests();
    } catch (err: any) {
      toast({
        title: "Request failed",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setAccessSubmitting(false);
    }
  };

  if (loading) {
    return (
      <DashboardLayout fullWidth hidePadding>
        <div className="flex items-center justify-center min-h-[60vh]">
          <Loader2 className="w-8 h-8 animate-spin text-primary-text" />
        </div>
      </DashboardLayout>
    );
  }

  if (!project) {
    return (
      <DashboardLayout>
        <div className="flex flex-col items-center justify-center min-h-[50vh] text-center">
          <div className="w-14 h-14 bg-muted rounded-2xl flex items-center justify-center mb-4">
            <Info className="w-7 h-7 text-muted-foreground/60" />
          </div>

          <h1 className="text-lg font-bold mb-2">
            {loadError === "forbidden" ? "Project Access Restricted" : loadError === "network" ? "Could Not Load Project" : "Project Not Found"}
          </h1>

          <p className="text-sm text-muted-foreground mb-4">
            {loadError === "forbidden"
              ? "You do not have access to this project."
              : loadError === "network"
                ? "Try again when your connection is restored."
                : "This project no longer exists."}
          </p>

          <Button onClick={() => navigate("/projects")}>
            Back to Projects
          </Button>
        </div>
      </DashboardLayout>
    );
  }

  const taskStats = {
    total: tasks.length,
    completed: tasks.filter((t) => t.status === "completed").length,
    inProgress: tasks.filter((t) => t.status === "in_progress").length,
    pending: tasks.filter((t) => t.status === "pending").length,
    inReview: tasks.filter((t) => t.status === "in_review").length,
    overdue: tasks.filter((task) =>
      task.deadline &&
      !["completed", "cancelled"].includes(task.status) &&
      new Date(task.deadline).getTime() < Date.now()
    ).length,
    eligibleTotal: tasks.filter((task) => task.status !== "cancelled").length,
  };

  const filteredTasks = tasks.filter((task) => {
    const matchesText = !taskSearch.trim() || `${task.title || ""} ${task.description || ""}`.toLowerCase().includes(taskSearch.trim().toLowerCase());
    const matchesStatus = taskStatusFilter === "all" || task.status === taskStatusFilter;
    return matchesText && matchesStatus;
  });
  const projectDeadline = project.dueDate || project.endDate;
  const projectOverdue = Boolean(projectDeadline && new Date(projectDeadline).getTime() < Date.now() && project.status !== "completed" && project.status !== "cancelled");

  // Dropbox remains an optional connected-storage reference; native project files are isolated in their own backend scope.
  const myProjectRole = members.find((member: any) => String((member as any).userId ?? (member as any).id) === String(authUser?.id))?.role as string | undefined;
  const canAttachProjectFiles = ["owner", "admin", "manager"].includes(String(workspaceRole)) || ["owner", "admin"].includes(String(myProjectRole));
  const canManageProjectMembers = ["owner", "admin"].includes(String(myProjectRole))
    || workspaceRole === "owner"
    || canPerformRoleOperation("assign_workspace_members", workspaceRole);
  const projectFiles = (
    <div className="space-y-5">
      <ProjectFilesManager projectId={project.id} workspaceId={project.companyId} canCreateReviewTask={canCreateProjectTask} onTaskCreated={() => void loadTasks()} />
      <ConnectedStorageAttachmentsSection targetType="project" targetId={project.id} canAttach={canAttachProjectFiles} initialAttachments={connectedStorageAttachments} title="Dropbox Connected Storage" />
    </div>
  );

  const totalTaskPages = Math.ceil(filteredTasks.length / tasksPerPage);
  const paginatedTasks = filteredTasks.slice(
    (taskPage - 1) * tasksPerPage,
    taskPage * tasksPerPage
  );
  const taskFilters = (
    <div className="flex flex-col gap-2 px-3 py-2 sm:flex-row">
      <div className="relative min-w-0 flex-1">
        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input aria-label="Search project tasks" value={taskSearch} onChange={(event) => { setTaskSearch(event.target.value); setTaskPage(1); }} placeholder="Search project tasks" className="h-8 pl-8 text-xs" />
      </div>
      <Select value={taskStatusFilter} onValueChange={(value) => { setTaskStatusFilter(value); setTaskPage(1); }}>
        <SelectTrigger aria-label="Filter project tasks by status" className="h-8 w-full text-xs sm:w-40"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All statuses</SelectItem>
          <SelectItem value="pending">Pending</SelectItem>
          <SelectItem value="in_progress">In Progress</SelectItem>
          <SelectItem value="in_review">In Review</SelectItem>
          <SelectItem value="completed">Completed</SelectItem>
          <SelectItem value="delayed">Delayed</SelectItem>
          <SelectItem value="cancelled">Cancelled</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
  const activityContent = (
    <section className="space-y-2 border-t pt-3" aria-label="Project activity history">
      <h3 className="text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">Recent activity</h3>
      {activityLoading ? <p className="text-xs text-muted-foreground">Loading activity…</p>
        : projectActivity.length ? <ol className="space-y-2">{projectActivity.map((event) => <li key={event.id} className="border-l-2 border-primary/20 pl-2.5">
          <p className="text-xs">{event.summary}</p>
          <p className="mt-0.5 text-[0.625rem] text-muted-foreground">{event.actor?.name || "Admiino"} · {format(new Date(event.occurredAt), "MMM d, yyyy h:mm a")}</p>
        </li>)}</ol>
          : <p className="text-xs text-muted-foreground">No project activity recorded yet.</p>}
    </section>
  );

  return (
    <DashboardLayout fullWidth hidePadding>
      <TooltipProvider delayDuration={100}>
        <div className="flex h-[calc(100vh-56px)] overflow-hidden bg-background">
          <div className="hidden md:flex">
            <ProjectMiniSidebar
              projects={projects}
              currentProjectId={project.id}
              workspaceId={activeCompanyId}
              onAddProject={() => navigate("/projects?create=true")}
            />
          </div>

          <div className="flex-1 min-w-0 overflow-y-auto">
            <div className="md:hidden flex items-center gap-2 p-3 border-b border-border bg-card overflow-x-auto scrollbar-none">
              {projects.map((p) => (
                <button
                  key={p.id}
                  onClick={() => navigate(`/projects/${p.id}?workspace=${encodeURIComponent(p.companyId || activeCompanyId || "")}`)}
                  className={cn(
                    "shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-all duration-200",
                    p.id === project.id
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:bg-muted/80"
                  )}
                >
                  {p.name}
                </button>
              ))}

              <button
                onClick={() => navigate("/projects?create=true")}
                className="shrink-0 px-3 py-1.5 rounded-full text-xs font-medium bg-muted text-muted-foreground hover:text-primary-text"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>

            <div className="relative border-b border-border bg-card overflow-hidden">
              <div className="relative h-28 md:h-36 bg-gradient-to-br from-primary/8 via-primary/4 to-accent/8">
                {project.logoUrl && (
                  <img
                    src={project.logoUrl}
                    alt=""
                    className="absolute inset-0 w-full h-full object-cover opacity-10 blur-md"
                  />
                )}

                <div className="absolute inset-0 bg-gradient-to-t from-card via-card/70 to-transparent" />
              </div>

              <div className="absolute bottom-0 left-0 right-0 px-4 md:px-6 pb-4">
                <div className="flex items-end gap-4">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        onClick={() => setIsLogoOpen(true)}
                        className="w-14 h-14 md:w-16 md:h-16 rounded-xl border-2 border-background bg-card shadow-elevated flex items-center justify-center shrink-0 overflow-hidden hover:border-primary/30 transition-all duration-200 group"
                      >
                        {project.logoUrl ? (
                          <img
                            src={project.logoUrl}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <FolderOpen className="w-6 h-6 text-muted-foreground group-hover:text-primary-text transition-colors" />
                        )}
                      </button>
                    </TooltipTrigger>

                    <TooltipContent>Change Logo</TooltipContent>
                  </Tooltip>

                  <div className="flex-1 min-w-0 pb-0.5">
                    <div className="flex items-center gap-2 mb-0.5">
                      <h1 className="font-bold text-lg md:text-xl truncate">
                        {project.name}
                      </h1>

                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[0.5625rem] uppercase tracking-wider shrink-0",
                          getStatusBadgeClass(project.status)
                        )}
                      >
                        {project.status}
                      </Badge>
                    </div>

                    {project.description && (
                      <div className="mb-1 max-w-2xl">
                        <p
                          className={cn(
                            "text-xs text-muted-foreground whitespace-pre-wrap break-words",
                            !descExpanded && "line-clamp-2"
                          )}
                        >
                          {project.description}
                        </p>

                        {project.description.length > 120 && (
                          <button
                            onClick={() => setDescExpanded((v) => !v)}
                            className="text-[0.625rem] font-semibold text-primary-text hover:underline mt-0.5"
                          >
                            {descExpanded ? "Show less" : "See more"}
                          </button>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-4 flex-wrap">
                      {(project.startDate || project.endDate) && (
                        <div className="flex items-center gap-1.5 text-[0.625rem] text-muted-foreground">
                          <Calendar className="w-3 h-3 shrink-0" />

                          <span>
                            {project.startDate
                              ? format(new Date(project.startDate), "MMM d, yyyy")
                              : "TBD"}{" "}
                            —{" "}
                            {project.endDate
                              ? format(new Date(project.endDate), "MMM d, yyyy")
                              : "TBD"}
                          </span>
                        </div>
                      )}

                      {members.length > 0 && (
                        <div className="flex items-center gap-1.5">
                          <div className="flex -space-x-1.5">
                            {members.slice(0, 5).map((m) => (
                              <Tooltip key={m.id}>
                                <TooltipTrigger>
                                  <Avatar className="w-5 h-5 border border-background">
                                    <AvatarFallback className="text-[0.4375rem] font-bold bg-primary/10 text-primary-text">
                                      {m.firstName?.[0]}
                                      {m.lastName?.[0]}
                                    </AvatarFallback>
                                  </Avatar>
                                </TooltipTrigger>

                                <TooltipContent className="text-[0.625rem]">
                                  {m.firstName} {m.lastName}
                                </TooltipContent>
                              </Tooltip>
                            ))}

                            {members.length > 5 && (
                              <Tooltip>
                                <TooltipTrigger>
                                  <Avatar className="w-5 h-5 border border-background">
                                    <AvatarFallback className="text-[0.4375rem] font-bold bg-muted text-muted-foreground">
                                      +{members.length - 5}
                                    </AvatarFallback>
                                  </Avatar>
                                </TooltipTrigger>

                                <TooltipContent className="text-[0.625rem]">
                                  {members.length - 5} more
                                </TooltipContent>
                              </Tooltip>
                            )}
                          </div>

                          <span className="text-[0.5625rem] text-muted-foreground font-medium">
                            {members.length} member
                            {members.length !== 1 ? "s" : ""}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 pb-0.5">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          size="icon"
                          variant="secondary"
                          className="h-8 w-8 shadow-sm"
                          onClick={() => setIsEditOpen(true)}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                      </TooltipTrigger>

                      <TooltipContent>Edit Project</TooltipContent>
                    </Tooltip>

                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          size="icon"
                          variant="secondary"
                          className="h-8 w-8 shadow-sm"
                          onClick={() => setIsCreateTaskOpen(true)}
                          disabled={!canCreateProjectTask}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </Button>
                      </TooltipTrigger>

                      <TooltipContent>
                        {canCreateProjectTask
                          ? "New Task"
                          : "You do not have permission to create project tasks"}
                      </TooltipContent>
                    </Tooltip>

                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          size="icon"
                          variant="secondary"
                          className="h-8 w-8 shadow-sm"
                          onClick={() => setIsCreateChecklistOpen(true)}
                        >
                          <ListChecks className="w-3.5 h-3.5" />
                        </Button>
                      </TooltipTrigger>

                      <TooltipContent>New Checklist</TooltipContent>
                    </Tooltip>

                    {project && (
                      <ClientViewShareButton
                        resourceType="project"
                        resourceId={project.id}
                      />
                    )}

                    {project && (workspaceRole === "owner" || workspaceRole === "admin") && (
                      <>
                        <Button size="sm" variant="outline" className="h-8 gap-1.5 shadow-sm" onClick={() => setExternalShareOpen(true)}>
                          <span className="hidden sm:inline text-[0.6875rem]">Invite external client</span>
                          <span className="sm:hidden text-[0.6875rem]">Invite</span>
                        </Button>
                        <ExternalShareDialog
                          open={externalShareOpen}
                          onOpenChange={setExternalShareOpen}
                          resourceType="project"
                          resourceId={project.id}
                          resourceName={project.name}
                          projectTasks={tasks.filter((t: any) => !t.parentTaskId).map((t: any) => ({ id: t.id, title: t.title }))}
                        />
                      </>
                    )}

                    {project && ["owner", "admin", "manager"].includes(String(workspaceRole)) && (
                      <>
                        <Button size="sm" variant="outline" className="h-8 gap-1.5 shadow-sm" onClick={() => setClientCommentsOpen(true)}>
                          <span className="text-[0.6875rem]">Client Comments</span>
                        </Button>
                        <ClientCommentsDialog open={clientCommentsOpen} onOpenChange={setClientCommentsOpen}>
                          <ClientCommentsDialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
                            <ClientCommentsDialogHeader><ClientCommentsDialogTitle>Client Comments — {project.name}</ClientCommentsDialogTitle></ClientCommentsDialogHeader>
                            {clientCommentsOpen && <ClientCommentsPanel resourceType="project" resourceId={project.id} />}
                          </ClientCommentsDialogContent>
                        </ClientCommentsDialog>
                      </>
                    )}

                    {canRequestProjectTaskAccess && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 gap-1.5 shadow-sm"
                            onClick={() => setAccessOpen(true)}
                            disabled={hasPendingProjectTaskAccessRequest}
                          >
                            <KeyRound className="w-3.5 h-3.5" />

                            <span className="hidden sm:inline text-[0.6875rem]">
                              {hasPendingProjectTaskAccessRequest
                                ? "Access Pending"
                                : "Request Access"}
                            </span>
                          </Button>
                        </TooltipTrigger>

                        <TooltipContent>
                          {hasPendingProjectTaskAccessRequest
                            ? "Your access request is already pending"
                            : "Request permission to create project tasks"}
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {isDesktopLayout && (
            <ResizablePanelGroup
              direction="horizontal"
              className="flex h-[calc(100vh-56px-144px)]"
            >
              <ResizablePanel
                defaultSize={25}
                minSize={12}
                maxSize={50}
                className="bg-card/40 overflow-hidden"
              >
                <div className="h-full overflow-y-auto">
                  <CollapsiblePanel
                    title="Overview"
                    icon={<Info className="w-3.5 h-3.5" />}
                    open={openPanels.overview}
                    onToggle={() => togglePanel("overview")}
                  >
                    <div className="px-3 pb-3 space-y-3">
                      {project?.id && <CustomFieldValueDisplay entityType="project" entityId={project.id} />}
                      {projectDeadline && (
                        <div className={cn("rounded-md border px-2.5 py-2 text-xs", projectOverdue ? "border-destructive/30 bg-destructive/5 text-destructive-text" : "text-muted-foreground")}>
                          <span className="font-medium">{projectOverdue ? "Project overdue" : "Project deadline"}</span>
                          <span className="ml-1">{format(new Date(projectDeadline), "MMM d, yyyy")}</span>
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-2">
                        <MiniStat
                          label="Tasks"
                          value={taskStats.total}
                          color="text-primary-text"
                        />
                        <MiniStat
                          label="Done"
                          value={taskStats.completed}
                          color="text-success-text"
                        />
                        <MiniStat
                          label="Active"
                          value={taskStats.inProgress}
                          color="text-info-text"
                        />
                        <MiniStat
                          label="Pending"
                          value={taskStats.pending}
                          color="text-warning-text"
                        />
                        <MiniStat
                          label="In Review"
                          value={taskStats.inReview}
                          color="text-info-text"
                        />
                        <MiniStat
                          label="Overdue"
                          value={taskStats.overdue}
                          color="text-destructive-text"
                        />
                      </div>

                      {taskStats.eligibleTotal > 0 ? (
                        <div className="min-w-0 space-y-1">
                          <div className="flex justify-between text-[0.5625rem] text-muted-foreground uppercase font-bold tracking-wider">
                            <span>Completion</span>
                            <span>
                              {Math.round(
                                (taskStats.completed / taskStats.eligibleTotal) * 100
                              )}
                              %
                            </span>
                          </div>

                          <Progress
                            value={(taskStats.completed / taskStats.eligibleTotal) * 100}
                            className="h-1.5"
                          />
                        </div>
                      ) : <p className="text-[0.625rem] text-muted-foreground">No eligible tasks to calculate progress.</p>}
                      {project?.id && <ProjectTimeSummary projectId={project.id} />}
                      <div className="border-t pt-2">
                        <Button type="button" variant="ghost" size="sm" className="h-7 w-full justify-start px-1 text-xs" onClick={() => setActivityOpen((open) => !open)} aria-expanded={activityOpen}>
                          <Activity className="mr-2 h-3.5 w-3.5" />Activity
                          <ChevronDown className={cn("ml-auto h-3.5 w-3.5 transition-transform", activityOpen && "rotate-180")} />
                        </Button>
                        {activityOpen && <div className="mt-2">{activityContent}</div>}
                      </div>
                    </div>
                  </CollapsiblePanel>

                  <CollapsiblePanel
                    title={`Members (${members.length})`}
                    icon={<Users className="w-3.5 h-3.5" />}
                    open={openPanels.members}
                    onToggle={() => togglePanel("members")}
                  >
                    <div className="px-3 pb-3 space-y-2">
                      <div className="flex gap-1.5">
                        <Input
                          type="email"
                          value={memberEmail}
                          onChange={(e) => setMemberEmail(e.target.value)}
                          placeholder="email@example.com"
                          className="h-7 text-[0.6875rem] bg-muted/30"
                          onKeyDown={(e) => e.key === "Enter" && addMember()}
                        />

                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              size="icon"
                              className="h-7 w-7 shrink-0"
                              onClick={addMember}
                              disabled={inviting || !memberEmail.trim()}
                            >
                              {inviting ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <UserPlus className="w-3 h-3" />
                              )}
                            </Button>
                          </TooltipTrigger>

                          <TooltipContent>Invite by email</TooltipContent>
                        </Tooltip>

                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              size="icon"
                              className="h-7 w-7 shrink-0 bg-primary/10 hover:bg-primary/20"
                              onClick={() => {
                                loadWorkspaceMembers();
                                setShowAddMemberDialog(true);
                              }}
                            >
                              <Plus className="w-3 h-3" />
                            </Button>
                          </TooltipTrigger>

                          <TooltipContent>Add workspace member</TooltipContent>
                        </Tooltip>
                      </div>

                      <div className="space-y-0.5 max-h-[200px] overflow-y-auto scrollbar-none">
                        {members.map((m) => (
                          <div
                            key={m.id}
                            className="flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-muted/30 transition-colors duration-150 group text-[0.6875rem]"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-6 h-6 rounded-lg bg-primary/10 flex items-center justify-center text-[0.5625rem] font-bold text-primary-text shrink-0">
                                {m.firstName?.[0]}
                                {m.lastName?.[0]}
                              </div>

                              <div className="min-w-0">
                                <p className="font-medium truncate leading-tight">
                                  {m.firstName} {m.lastName}
                                </p>

                                <div className="text-[0.5625rem] text-muted-foreground truncate">
                                  {m.role === "owner" ? (
                                    <span className="font-semibold text-primary-text">Project owner</span>
                                  ) : canManageProjectMembers ? (
                                    <DropdownMenu>
                                      <DropdownMenuTrigger asChild>
                                        <button type="button" aria-label={`Change project role for ${m.firstName} ${m.lastName}`} className="text-muted-foreground hover:text-foreground hover:underline cursor-pointer">Project · {m.role}</button>
                                      </DropdownMenuTrigger>
                                      <DropdownMenuContent align="start" className="w-32">
                                        <DropdownMenuItem onClick={() => updateMemberRole(m.userId || m.id, "admin")} className={m.role === "admin" ? "bg-muted" : ""}>
                                          Admin
                                        </DropdownMenuItem>
                                        <DropdownMenuItem onClick={() => updateMemberRole(m.userId || m.id, "member")} className={m.role === "member" ? "bg-muted" : ""}>
                                          Member
                                        </DropdownMenuItem>
                                        <DropdownMenuItem onClick={() => updateMemberRole(m.userId || m.id, "viewer")} className={m.role === "viewer" ? "bg-muted" : ""}>
                                          Viewer
                                        </DropdownMenuItem>
                                      </DropdownMenuContent>
                                    </DropdownMenu>
                                  ) : <span className="capitalize">Project · {m.role}</span>}
                                </div>
                              </div>
                            </div>

                            {m.role !== "owner" && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-5 w-5 opacity-0 group-hover:opacity-100 text-destructive-text transition-opacity"
                                    onClick={() => removeMember(m.userId || m.id)}
                                  >
                                    <X className="w-3 h-3" />
                                  </Button>
                                </TooltipTrigger>

                                <TooltipContent>Remove</TooltipContent>
                              </Tooltip>
                            )}
                          </div>
                        ))}

                        {members.length === 0 && (
                          <p className="text-[0.625rem] text-muted-foreground text-center py-4 italic">
                            No members yet
                          </p>
                        )}
                      </div>

                      {invites.length > 0 && (
                        <div className="pt-2 border-t border-border space-y-1">
                          <p className="text-[0.5625rem] font-bold text-muted-foreground uppercase tracking-wider">
                            Pending Invites
                          </p>

                          {invites
                            .filter(
                              (inv) =>
                                inv.status === "pending" ||
                                inv.status === "pending_workspace"
                            )
                            .map((inv) => (
                              <div
                                key={inv.id}
                                className="flex items-center justify-between py-1 px-2 rounded-lg bg-warning/5 text-[0.625rem]"
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Mail className="w-3 h-3 text-warning-text shrink-0" />
                                  <span className="truncate">{inv.email}</span>
                                </div>

                                <div className="flex items-center gap-0.5 shrink-0">
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        className="h-5 w-5"
                                        onClick={() => resendInvite(inv.id)}
                                      >
                                        <RefreshCw className="w-2.5 h-2.5" />
                                      </Button>
                                    </TooltipTrigger>

                                    <TooltipContent>Resend</TooltipContent>
                                  </Tooltip>

                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        className="h-5 w-5 text-destructive-text"
                                        onClick={() => revokeInvite(inv.id)}
                                      >
                                        <XCircle className="w-2.5 h-2.5" />
                                      </Button>
                                    </TooltipTrigger>

                                    <TooltipContent>Revoke</TooltipContent>
                                  </Tooltip>
                                </div>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  </CollapsiblePanel>

                  <CollapsiblePanel
                    title="Settings"
                    icon={<Settings className="w-3.5 h-3.5" />}
                    open={openPanels.settings}
                    onToggle={() => togglePanel("settings")}
                  >
                    <div className="px-3 pb-3 space-y-2.5">
                      <div className="space-y-1">
                        <label className="text-[0.5625rem] font-bold text-muted-foreground uppercase tracking-wider">
                          Name
                        </label>

                        <Input
                          value={settingsForm.name}
                          onChange={(e) =>
                            setSettingsForm((p) => ({
                              ...p,
                              name: e.target.value,
                            }))
                          }
                          className="h-7 text-[0.6875rem]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[0.5625rem] font-bold text-muted-foreground uppercase tracking-wider">
                          Description
                        </label>

                        <Textarea
                          value={settingsForm.description}
                          onChange={(e) =>
                            setSettingsForm((p) => ({
                              ...p,
                              description: e.target.value,
                            }))
                          }
                          className="text-[0.6875rem] min-h-[50px]"
                          rows={2}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="text-[0.5625rem] font-bold text-muted-foreground uppercase tracking-wider">
                            Start
                          </label>

                          <Input
                            type="date"
                            value={settingsForm.startDate}
                            onChange={(e) =>
                              setSettingsForm((p) => ({
                                ...p,
                                startDate: e.target.value,
                              }))
                            }
                            className="h-7 text-[0.625rem] px-1.5"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[0.5625rem] font-bold text-muted-foreground uppercase tracking-wider">
                            End
                          </label>

                          <Input
                            type="date"
                            value={settingsForm.endDate}
                            onChange={(e) =>
                              setSettingsForm((p) => ({
                                ...p,
                                endDate: e.target.value,
                              }))
                            }
                            className="h-7 text-[0.625rem] px-1.5"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[0.5625rem] font-bold text-muted-foreground uppercase tracking-wider">
                          Status
                        </label>

                        <select
                          value={settingsForm.status}
                          onChange={(e) =>
                            setSettingsForm((p) => ({
                              ...p,
                              status: e.target.value as ProjectStatus,
                            }))
                          }
                          className="flex h-7 w-full rounded-lg border border-input bg-background px-2 text-[0.6875rem]"
                        >
                          {PROJECT_STATUS_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>{option.label}</option>
                          ))}
                        </select>
                      </div>

                      <Button
                        onClick={saveSettings}
                        disabled={savingSettings}
                        className="w-full h-7 text-[0.625rem] gap-1.5"
                      >
                        {savingSettings ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Save className="w-3 h-3" />
                        )}
                        Save Settings
                      </Button>
                    </div>
                  </CollapsiblePanel>
                </div>
              </ResizablePanel>

              <ResizableHandle
                withHandle
                className="bg-border hover:bg-primary/30 transition-colors"
              />

              <ResizablePanel defaultSize={45} minSize={25} className="overflow-hidden">
                <div className="h-full overflow-y-auto">
                  <CollapsiblePanel
                    title={`Tasks (${tasks.length})`}
                    icon={<ClipboardList className="w-3.5 h-3.5" />}
                    open={openPanels.tasks}
                    onToggle={() => togglePanel("tasks")}
                    action={
                      <div className="flex items-center gap-1">
                        <div className="flex items-center bg-muted/40 rounded-md p-0.5">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setTaskView("table");
                                }}
                                className={cn(
                                  "p-1 rounded-sm transition-all duration-200",
                                  taskView === "table"
                                    ? "bg-card shadow-sm"
                                    : "text-muted-foreground hover:text-foreground"
                                )}
                              >
                                <LayoutList className="w-3 h-3" />
                              </button>
                            </TooltipTrigger>

                            <TooltipContent className="text-[0.625rem]">
                              Table View
                            </TooltipContent>
                          </Tooltip>

                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setTaskView("kanban");
                                }}
                                className={cn(
                                  "p-1 rounded-sm transition-all duration-200",
                                  taskView === "kanban"
                                    ? "bg-card shadow-sm"
                                    : "text-muted-foreground hover:text-foreground"
                                )}
                              >
                                <Kanban className="w-3 h-3" />
                              </button>
                            </TooltipTrigger>

                            <TooltipContent className="text-[0.625rem]">
                              Board View
                            </TooltipContent>
                          </Tooltip>
                        </div>

                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-6 w-6"
                              onClick={(e) => {
                                e.stopPropagation();
                                setIsCreateTaskOpen(true);
                              }}
                              disabled={!canCreateProjectTask}
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </Button>
                          </TooltipTrigger>

                          <TooltipContent>New Task</TooltipContent>
                        </Tooltip>
                      </div>
                    }
                  >
                    {hasProjectViewFilter && (
                      <p className="px-4 pt-3 text-xs text-muted-foreground">
                        Your project/task visibility is filtered by workspace
                        policy.
                      </p>
                    )}
                    {taskFilters}

                    {tasks.length === 0 ? (
                      <div className="px-4 py-10 text-center">
                        <div className="w-12 h-12 bg-muted rounded-2xl flex items-center justify-center mx-auto mb-3">
                          <ClipboardList className="w-6 h-6 text-muted-foreground/40" />
                        </div>

                        <p className="text-xs text-muted-foreground mb-3">
                          No tasks yet
                        </p>

                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-[0.625rem] gap-1"
                          onClick={() => setIsCreateTaskOpen(true)}
                          disabled={!canCreateProjectTask}
                        >
                          <Plus className="w-3 h-3" />
                          Add Task
                        </Button>
                      </div>
                    ) : filteredTasks.length === 0 ? (
                      <p className="px-4 py-8 text-center text-xs text-muted-foreground">No tasks match the selected search and filters.</p>
                    ) : taskView === "kanban" ? (
                      <KanbanBoard
                        tasks={filteredTasks}
                        onEdit={handleOpenTaskEdit}
                        onView={(taskId) => navigate(`/task-details/${taskId}`)}
                      />
                    ) : (
                      <div>
                        <div className="hidden sm:grid grid-cols-[2fr,1fr,1fr,1fr,auto] gap-1 px-3 py-1.5 border-b border-border bg-muted/20 text-[0.5625rem] font-bold text-muted-foreground uppercase tracking-wider">
                          <div>Task</div>
                          <div>Priority</div>
                          <div>Status</div>
                          <div>Due</div>
                          <div>Actions</div>
                        </div>

                        <div className="divide-y divide-border">
                          {paginatedTasks.map((task) => (
                            <div
                              key={task.id}
                              className="grid grid-cols-1 sm:grid-cols-[2fr,1fr,1fr,1fr,auto] gap-1 px-3 py-2 items-center hover:bg-muted/20 transition-colors duration-150 group text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <div
                                  className={cn(
                                    "w-1.5 h-1.5 rounded-full shrink-0",
                                    task.status === "completed"
                                      ? "bg-success"
                                      : task.status === "in_progress"
                                      ? "bg-info"
                                      : task.status === "cancelled"
                                      ? "bg-destructive"
                                      : "bg-warning"
                                  )}
                                />

                                <p
                                  className={cn(
                                    "font-medium truncate text-[0.6875rem]",
                                    task.status === "completed" &&
                                      "line-through text-muted-foreground"
                                  )}
                                >
                                  {task.title}
                                </p>
                                <BlockedBadge task={task} />

                                {task.assignee && (
                                  <Tooltip>
                                    <TooltipTrigger>
                                      <Avatar className="w-4 h-4 shrink-0">
                                        <AvatarFallback className="text-[0.375rem] font-bold bg-primary/10 text-primary-text">
                                          {task.assignee.firstName?.[0]}
                                          {task.assignee.lastName?.[0]}
                                        </AvatarFallback>
                                      </Avatar>
                                    </TooltipTrigger>

                                    <TooltipContent className="text-[0.625rem]">
                                      {task.assignee.firstName}{" "}
                                      {task.assignee.lastName}
                                    </TooltipContent>
                                  </Tooltip>
                                )}
                              </div>

                              <div>
                                {task.priority && (
                                  <Badge
                                    variant="outline"
                                    className={cn(
                                      "text-[0.5rem] px-1.5 h-4",
                                      getPriorityBadgeClass(task.priority)
                                    )}
                                  >
                                    {getPriorityDisplay(task.priority)}
                                  </Badge>
                                )}
                              </div>

                              <div>
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    "text-[0.5rem] px-1.5 h-4",
                                    getStatusBadgeClass(task.status)
                                  )}
                                >
                                  {getStatusDisplay(task.status)}
                                </Badge>
                              </div>

                              <div className="text-[0.625rem] text-muted-foreground">
                                {task.deadline
                                  ? format(new Date(task.deadline), "MMM d")
                                  : "—"}
                              </div>

                              <div className="flex items-center gap-0.5">
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      className="h-6 w-6"
                                      onClick={() =>
                                        navigate(`/task-details/${task.id}`)
                                      }
                                    >
                                      <Eye className="w-3 h-3" />
                                    </Button>
                                  </TooltipTrigger>

                                  <TooltipContent className="text-[0.625rem]">
                                    View
                                  </TooltipContent>
                                </Tooltip>

                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      className="h-6 w-6"
                                      onClick={() => handleOpenTaskEdit(task.id)}
                                    >
                                      <Pencil className="w-3 h-3" />
                                    </Button>
                                  </TooltipTrigger>

                                  <TooltipContent className="text-[0.625rem]">
                                    Edit
                                  </TooltipContent>
                                </Tooltip>
                              </div>
                            </div>
                          ))}
                        </div>

                        {totalTaskPages > 1 && (
                          <div className="flex items-center justify-between px-3 py-2 border-t border-border bg-muted/10">
                            <span className="text-[0.5625rem] text-muted-foreground">
                              {(taskPage - 1) * tasksPerPage + 1}–
                              {Math.min(taskPage * tasksPerPage, filteredTasks.length)}{" "}
                              of {filteredTasks.length}
                            </span>

                            <div className="flex items-center gap-0.5">
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-6 w-6"
                                onClick={() => setTaskPage(1)}
                                disabled={taskPage === 1}
                              >
                                <ChevronsLeft className="w-3 h-3" />
                              </Button>

                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-6 w-6"
                                onClick={() => setTaskPage((p) => p - 1)}
                                disabled={taskPage === 1}
                              >
                                <ChevronLeft className="w-3 h-3" />
                              </Button>

                              <span className="text-[0.625rem] px-2 font-medium">
                                {taskPage}/{totalTaskPages}
                              </span>

                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-6 w-6"
                                onClick={() => setTaskPage((p) => p + 1)}
                                disabled={taskPage === totalTaskPages}
                              >
                                <ChevronRight className="w-3 h-3" />
                              </Button>

                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-6 w-6"
                                onClick={() => setTaskPage(totalTaskPages)}
                                disabled={taskPage === totalTaskPages}
                              >
                                <ChevronsRight className="w-3 h-3" />
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </CollapsiblePanel>
                </div>
              </ResizablePanel>

              <ResizableHandle
                withHandle
                className="bg-border hover:bg-primary/30 transition-colors"
              />

              <ResizablePanel
                defaultSize={30}
                minSize={15}
                maxSize={55}
                className="overflow-hidden"
              >
                <div className="h-full overflow-y-auto">
                  <CollapsiblePanel
                    title={`Checklists (${checklists.length})`}
                    icon={<ListChecks className="w-3.5 h-3.5" />}
                    open={openPanels.checklists}
                    onToggle={() => togglePanel("checklists")}
                    action={
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6"
                            onClick={(e) => {
                              e.stopPropagation();
                              setIsCreateChecklistOpen(true);
                            }}
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </Button>
                        </TooltipTrigger>

                        <TooltipContent>New Checklist</TooltipContent>
                      </Tooltip>
                    }
                  >
                    <div className="space-y-0">
                      {checklists.length === 0 ? (
                        <div className="px-4 py-10 text-center">
                          <div className="w-12 h-12 bg-muted rounded-2xl flex items-center justify-center mx-auto mb-3">
                            <ListChecks className="w-6 h-6 text-muted-foreground/40" />
                          </div>

                          <p className="text-xs text-muted-foreground mb-3">
                            No checklists yet
                          </p>

                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[0.625rem] gap-1"
                            onClick={() => setIsCreateChecklistOpen(true)}
                          >
                            <Plus className="w-3 h-3" />
                            Add Checklist
                          </Button>
                        </div>
                      ) : (
                        checklists.map((cl) => (
                          <ChecklistPanel
                            key={cl.id}
                            projectId={project.id}
                            checklist={cl}
                            onToggleItem={handleToggleItem}
                            onDeleteItem={handleDeleteChecklistItem}
                            onDeleteChecklist={handleDeleteChecklist}
                            onRefresh={loadChecklists}
                          />
                        ))
                      )}
                    </div>
                  </CollapsiblePanel>
                  <div className="px-3 py-3 border-t">{projectFiles}</div>
                </div>
              </ResizablePanel>
            </ResizablePanelGroup>
            )}

            {/* Mobile / Tablet stacked layout */}
            {!isDesktopLayout && (
            <div className="divide-y divide-border">
              <CollapsiblePanel
                title="Overview"
                icon={<Info className="w-3.5 h-3.5" />}
                open={openPanels.overview}
                onToggle={() => togglePanel("overview")}
              >
                <div className="px-3 pb-3 space-y-3">
                  {project?.id && <CustomFieldValueDisplay entityType="project" entityId={project.id} />}
                  {projectDeadline && (
                    <div className={cn("rounded-md border px-2.5 py-2 text-xs", projectOverdue ? "border-destructive/30 bg-destructive/5 text-destructive-text" : "text-muted-foreground")}>
                      <span className="font-medium">{projectOverdue ? "Project overdue" : "Project deadline"}</span>
                      <span className="ml-1">{format(new Date(projectDeadline), "MMM d, yyyy")}</span>
                    </div>
                  )}
                  <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">
                    <MiniStat label="Tasks" value={taskStats.total} color="text-primary-text" />
                    <MiniStat label="Done" value={taskStats.completed} color="text-success-text" />
                    <MiniStat label="Active" value={taskStats.inProgress} color="text-info-text" />
                    <MiniStat label="Pending" value={taskStats.pending} color="text-warning-text" />
                    <MiniStat label="In Review" value={taskStats.inReview} color="text-info-text" />
                    <MiniStat label="Overdue" value={taskStats.overdue} color="text-destructive-text" />
                  </div>
                  {taskStats.eligibleTotal > 0 ? (
                    <div className="min-w-0 space-y-1">
                      <div className="flex justify-between text-[0.625rem] text-muted-foreground uppercase font-bold tracking-wider">
                        <span>Completion</span>
                        <span>{Math.round((taskStats.completed / taskStats.eligibleTotal) * 100)}%</span>
                      </div>
                      <Progress value={(taskStats.completed / taskStats.eligibleTotal) * 100} className="h-2" />
                    </div>
                  ) : <p className="text-[0.625rem] text-muted-foreground">No eligible tasks to calculate progress.</p>}
                  {project?.id && <ProjectTimeSummary projectId={project.id} />}
                  <div className="border-t pt-2">
                    <Button type="button" variant="ghost" size="sm" className="h-8 w-full justify-start px-1 text-xs" onClick={() => setActivityOpen((open) => !open)} aria-expanded={activityOpen}>
                      <Activity className="mr-2 h-3.5 w-3.5" />Activity
                      <ChevronDown className={cn("ml-auto h-3.5 w-3.5 transition-transform", activityOpen && "rotate-180")} />
                    </Button>
                    {activityOpen && <div className="mt-2">{activityContent}</div>}
                  </div>
                </div>
              </CollapsiblePanel>

              <CollapsiblePanel
                title={`Tasks (${tasks.length})`}
                icon={<ClipboardList className="w-3.5 h-3.5" />}
                open={openPanels.tasks}
                onToggle={() => togglePanel("tasks")}
                action={
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsCreateTaskOpen(true);
                    }}
                    disabled={!canCreateProjectTask}
                  >
                    <Plus className="w-4 h-4" />
                  </Button>
                }
              >
                {taskFilters}
                {tasks.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                    No tasks yet
                  </div>
                ) : filteredTasks.length === 0 ? (
                  <p className="px-4 py-8 text-center text-xs text-muted-foreground">No tasks match the selected search and filters.</p>
                ) : (
                  <div className="divide-y divide-border">
                    {paginatedTasks.map((task) => (
                      <button
                        key={task.id}
                        onClick={() => navigate(`/task-details/${task.id}`)}
                        className="w-full text-left px-3 py-2.5 hover:bg-muted/30 transition-colors active:bg-muted/50"
                      >
                        <div className="flex items-center gap-2">
                          <div className={cn(
                            "w-1.5 h-1.5 rounded-full shrink-0",
                            task.status === "completed" ? "bg-success" :
                            task.status === "in_progress" ? "bg-info" :
                            task.status === "cancelled" ? "bg-destructive" : "bg-warning"
                          )} />
                          <p className="text-sm font-medium truncate flex-1">{task.title}</p>
                          <BlockedBadge task={task} />
                        </div>
                        <div className="mt-1 flex items-center gap-2 flex-wrap pl-3.5">
                          <Badge variant="outline" className={cn("text-[0.5625rem] px-1.5 h-4", getStatusBadgeClass(task.status))}>
                            {getStatusDisplay(task.status)}
                          </Badge>
                          {task.priority && (
                            <Badge variant="outline" className={cn("text-[0.5625rem] px-1.5 h-4", getPriorityBadgeClass(task.priority))}>
                              {getPriorityDisplay(task.priority)}
                            </Badge>
                          )}
                          {task.deadline && (
                            <span className="text-[0.625rem] text-muted-foreground">
                              {format(new Date(task.deadline), "MMM d")}
                            </span>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
                {totalTaskPages > 1 && (
                  <div className="flex items-center justify-between px-3 py-2 border-t border-border bg-muted/10">
                    <span className="text-[0.625rem] text-muted-foreground">
                      {(taskPage - 1) * tasksPerPage + 1}–
                      {Math.min(taskPage * tasksPerPage, filteredTasks.length)} of {filteredTasks.length}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setTaskPage((p) => p - 1)} disabled={taskPage === 1}>
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </Button>
                      <span className="text-[0.6875rem] px-1 font-medium">{taskPage}/{totalTaskPages}</span>
                      <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setTaskPage((p) => p + 1)} disabled={taskPage === totalTaskPages}>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </CollapsiblePanel>

              <CollapsiblePanel
                title={`Checklists (${checklists.length})`}
                icon={<ListChecks className="w-3.5 h-3.5" />}
                open={openPanels.checklists}
                onToggle={() => togglePanel("checklists")}
                action={
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsCreateChecklistOpen(true);
                    }}
                  >
                    <Plus className="w-4 h-4" />
                  </Button>
                }
              >
                {checklists.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-muted-foreground">No checklists yet</div>
                ) : (
                  checklists.map((cl) => (
                    <ChecklistPanel
                      key={cl.id}
                      projectId={project.id}
                      checklist={cl}
                      onToggleItem={handleToggleItem}
                      onDeleteItem={handleDeleteChecklistItem}
                      onDeleteChecklist={handleDeleteChecklist}
                      onRefresh={loadChecklists}
                    />
                  ))
                )}
              </CollapsiblePanel>

              <div className="px-3 py-3 border rounded-lg">{projectFiles}</div>

              <CollapsiblePanel
                title={`Members (${members.length})`}
                icon={<Users className="w-3.5 h-3.5" />}
                open={openPanels.members}
                onToggle={() => togglePanel("members")}
              >
                <div className="px-3 pb-3 space-y-2">
                  <div className="flex gap-1.5">
                    <Input
                      type="email"
                      value={memberEmail}
                      onChange={(e) => setMemberEmail(e.target.value)}
                      placeholder="email@example.com"
                      className="h-8 text-xs"
                      onKeyDown={(e) => e.key === "Enter" && addMember()}
                    />
                    <Button size="icon" className="h-8 w-8 shrink-0" onClick={addMember} disabled={inviting || !memberEmail.trim()}>
                      {inviting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                    </Button>
                  </div>
                  <div className="space-y-1">
                    {members.map((m) => (
                      <div key={m.id} className="flex items-center justify-between py-1.5 px-2 rounded-lg bg-muted/20">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center text-[0.625rem] font-bold text-primary-text shrink-0">
                            {m.firstName?.[0]}{m.lastName?.[0]}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-medium truncate">{m.firstName} {m.lastName}</p>
                            {m.role === "owner" ? (
                              <p className="text-[0.625rem] font-semibold text-primary-text truncate">Project owner</p>
                            ) : (
                              canManageProjectMembers ? <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <button type="button" aria-label={`Change project role for ${m.firstName} ${m.lastName}`} className="text-[0.625rem] text-muted-foreground truncate capitalize hover:text-foreground hover:underline">Project · {m.role}</button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="start" className="w-32">
                                  <DropdownMenuItem onClick={() => updateMemberRole(m.userId || m.id, "admin")} className={m.role === "admin" ? "bg-muted" : ""}>Admin</DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => updateMemberRole(m.userId || m.id, "member")} className={m.role === "member" ? "bg-muted" : ""}>Member</DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => updateMemberRole(m.userId || m.id, "viewer")} className={m.role === "viewer" ? "bg-muted" : ""}>Viewer</DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu> : <p className="text-[0.625rem] text-muted-foreground truncate capitalize">Project · {m.role}</p>
                            )}
                          </div>
                        </div>
                        {m.role !== "owner" && (
                          <Button size="icon" variant="ghost" className="h-6 w-6 text-destructive-text" onClick={() => removeMember(m.userId || m.id)}>
                            <X className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    ))}
                    {members.length === 0 && (
                      <p className="text-xs text-muted-foreground text-center py-3 italic">No members yet</p>
                    )}
                  </div>
                </div>
              </CollapsiblePanel>
            </div>
            )}

            {/* Add Workspace Member Dialog */}
            <Dialog open={showAddMemberDialog} onOpenChange={setShowAddMemberDialog}>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Add Workspace Member</DialogTitle>
                  <DialogDescription>
                    Select an existing workspace member to add to this project.
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium">Member</Label>
                    <Select value={selectedWorkspaceMemberId} onValueChange={setSelectedWorkspaceMemberId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select a team member" />
                      </SelectTrigger>
                      <SelectContent>
                        {workspaceMembers.map((m) => (
                          <SelectItem key={m.userId} value={m.userId}>
                            {m.user.firstName} {m.user.lastName} ({m.user.email})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium">Role</Label>
                    <Select value={selectedMemberRole} onValueChange={(v: any) => setSelectedMemberRole(v)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="admin">Admin</SelectItem>
                        <SelectItem value="member">Member</SelectItem>
                        <SelectItem value="viewer">Viewer</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <DialogFooter>
                  <Button variant="outline" onClick={() => setShowAddMemberDialog(false)} disabled={addingDirectMember}>
                    Cancel
                  </Button>
                  <Button onClick={addDirectMember} disabled={addingDirectMember || !selectedWorkspaceMemberId}>
                    {addingDirectMember && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                    Add Member
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Dialog open={accessOpen} onOpenChange={setAccessOpen}>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-primary-text" />
                    Request Project Task Access
                  </DialogTitle>

                  <DialogDescription className="text-xs">
                    Send a request to workspace admins to allow you create tasks
                    within projects.
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-2">
                  <label className="text-[0.625rem] font-bold text-muted-foreground uppercase tracking-wider">
                    Reason optional
                  </label>

                  <Textarea
                    value={accessReason}
                    onChange={(e) => setAccessReason(e.target.value)}
                    placeholder="Why do you need this access?"
                    rows={3}
                    className="text-sm"
                  />
                </div>

                <DialogFooter>
                  <Button
                    variant="outline"
                    onClick={() => setAccessOpen(false)}
                    disabled={accessSubmitting}
                  >
                    Cancel
                  </Button>

                  <Button
                    onClick={submitAccessRequest}
                    disabled={accessSubmitting}
                    className="gap-1.5"
                  >
                    {accessSubmitting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <KeyRound className="w-3.5 h-3.5" />
                    )}
                    Send Request
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </div>
      </TooltipProvider>

      <ProjectLogoUploader
        projectId={project.id}
        currentLogoUrl={project.logoUrl}
        onLogoUpdated={handleLogoUpdated}
        isOpen={isLogoOpen}
        onClose={() => setIsLogoOpen(false)}
      />

      <EditProjectDrawer
        project={project}
        open={isEditOpen}
        onOpenChange={setIsEditOpen}
        onSuccess={refreshAll}
        mode="edit"
      />

      <CreateProjectTaskDialog
        projectId={project.id}
        open={isCreateTaskOpen}
        onOpenChange={setIsCreateTaskOpen}
        onSuccess={() => {
          loadTasks();
          loadProject();
          loadProjectActivity();
        }}
      />

      <CreateChecklistDialog
        projectId={project.id}
        open={isCreateChecklistOpen}
        onOpenChange={setIsCreateChecklistOpen}
        onSuccess={() => {
          loadChecklists();
          loadProject();
        }}
      />

      <TaskEditDrawer
        open={taskEditDrawerOpen}
        onOpenChange={setTaskEditDrawerOpen}
        taskId={taskEditDrawerId}
        onTaskUpdated={handleTaskUpdated}
        onTaskDeleted={handleTaskDeleted}
      />
    </DashboardLayout>
  );
}

function CollapsiblePanel({
  title,
  icon,
  open,
  onToggle,
  children,
  action,
}: {
  title: string;
  icon: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Collapsible open={open} onOpenChange={onToggle}>
      {/* Use a div instead of a button so action-area buttons are never nested
          inside another button element. The div gets role/keyboard handling for
          equivalent accessibility. */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={onToggle}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(); } }}
        className="w-full flex items-center gap-2 px-3 py-2.5 text-left hover:bg-muted/20 transition-colors duration-150 border-b border-border group cursor-pointer select-none"
      >
        {open ? (
          <ChevronDown className="w-3 h-3 text-muted-foreground transition-transform" />
        ) : (
          <ChevronRight className="w-3 h-3 text-muted-foreground transition-transform" />
        )}

        <span className="text-muted-foreground">{icon}</span>

        <span className="text-[0.6875rem] font-semibold flex-1 tracking-tight">
          {title}
        </span>

        {action && (
          <div
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {action}
          </div>
        )}
      </div>

      <CollapsibleContent className="animate-accordion-down">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

function MiniStat({
  label,
  value,
  color,
}: {
  label: string;
  value: number | string;
  color?: string;
}) {
  return (
    <div className="bg-muted/25 rounded-lg p-2 text-center transition-colors duration-200 hover:bg-muted/40">
      <p className={cn("text-lg font-bold leading-none", color || "text-foreground")}>
        {value}
      </p>

      <p className="text-[0.5rem] font-bold text-muted-foreground uppercase tracking-wider mt-0.5">
        {label}
      </p>
    </div>
  );
}

function ChecklistPanel({
  projectId,
  checklist,
  onToggleItem,
  onDeleteItem,
  onDeleteChecklist,
  onRefresh,
}: {
  projectId: string;
  checklist: ProjectChecklist;
  onToggleItem: (clId: string, itemId: string, checked: boolean) => void;
  onDeleteItem: (clId: string, itemId: string) => void;
  onDeleteChecklist: (clId: string) => void;
  onRefresh: () => void;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(true);
  const [newItem, setNewItem] = useState("");

  const items = checklist.items || [];
  const completed = items.filter((i) => i.isCompleted).length;
  const progress = items.length > 0 ? (completed / items.length) * 100 : 0;

  const addItem = async () => {
    if (!newItem.trim()) return;

    try {
      await api.createChecklistItem(projectId, checklist.id, newItem.trim());
      setNewItem("");
      onRefresh();
    } catch (err: any) {
      toast({
        title: "Failed",
        description: err.message,
        variant: "destructive",
      });
    }
  };

  return (
    <div className="border-b border-border">
      <div className="flex items-center gap-2 px-3 py-2 hover:bg-muted/15 transition-colors duration-150">
        <button onClick={() => setOpen(!open)} className="shrink-0">
          {open ? (
            <ChevronDown className="w-3 h-3 text-muted-foreground" />
          ) : (
            <ChevronRight className="w-3 h-3 text-muted-foreground" />
          )}
        </button>

        <span className="text-[0.6875rem] font-semibold flex-1 truncate">
          {checklist.title}
        </span>

        <span className="text-[0.5625rem] text-muted-foreground shrink-0">
          {completed}/{items.length}
        </span>

        <Progress value={progress} className="w-12 h-1 shrink-0" />

        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button size="icon" variant="ghost" className="h-5 w-5 shrink-0">
                  <MoreHorizontal className="w-3 h-3" />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>

            <TooltipContent>Options</TooltipContent>
          </Tooltip>

          <DropdownMenuContent align="end">
            <DropdownMenuItem
              className="text-destructive-text text-xs"
              onClick={() => onDeleteChecklist(checklist.id)}
            >
              <Trash2 className="w-3 h-3 mr-1.5" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {open && (
        <div className="px-3 pb-2 space-y-0.5">
          {items.map((item) => (
            <div key={item.id} className="flex items-center gap-2 py-1 group pl-5">
              <Checkbox
                checked={item.isCompleted}
                onCheckedChange={(checked) =>
                  onToggleItem(checklist.id, item.id, !!checked)
                }
                className="h-3.5 w-3.5"
              />

              <span
                className={cn(
                  "text-[0.6875rem] flex-1 transition-all",
                  item.isCompleted && "line-through text-muted-foreground"
                )}
              >
                {item.title}
              </span>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-4 w-4 opacity-0 group-hover:opacity-100 text-destructive-text transition-opacity"
                    onClick={() => onDeleteItem(checklist.id, item.id)}
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </Button>
                </TooltipTrigger>

                <TooltipContent>Delete</TooltipContent>
              </Tooltip>
            </div>
          ))}

          <div className="flex items-center gap-1.5 pl-5 pt-1">
            <Input
              value={newItem}
              onChange={(e) => setNewItem(e.target.value)}
              placeholder="Add item..."
              className="h-6 text-[0.625rem] bg-transparent border-none shadow-none px-0 focus-visible:ring-0"
              onKeyDown={(e) => e.key === "Enter" && addItem()}
            />

            {newItem.trim() && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-5 w-5"
                    onClick={addItem}
                  >
                    <Plus className="w-3 h-3" />
                  </Button>
                </TooltipTrigger>

                <TooltipContent>Add</TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
