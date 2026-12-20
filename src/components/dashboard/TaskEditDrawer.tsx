import { memberLabel } from "@/lib/memberIdentity";
import { triggerBlobDownload } from "@/lib/api";
import { classifyTaskLoadError } from "@/lib/taskLoadError";
import { TaskLoadErrorPanel } from "@/components/tasks/TaskLoadErrorPanel";
import TaskDescriptionText from "@/components/tasks/TaskDescriptionText";
import { dependencyWarningMessage } from "@/lib/taskDependencies";
// src/components/dashboard/TaskEditDrawer.tsx

import { useState, useEffect, useRef, useMemo } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import {
  CalendarIcon,
  Loader2,
  Upload,
  X,
  Download,
  FileText,
  Trash2,
  UserMinus,
  AlertTriangle,
  Lock,
  ExternalLink,
} from "lucide-react";

import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { api, Task, CompanyMember, TaskAttachment, UpdateTaskData } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkspaceSettings } from "@/hooks/useWorkspaceSettings";
import CompanyBadge from "@/components/CompanyBadge";
import SubtaskList from "@/components/tasks/SubtaskList";
import TaskWatcherSection from "@/components/tasks/TaskWatcherSection";
import TaskActivityTimeline from "@/components/tasks/TaskActivityTimeline";
import TeamSelector from "@/components/TeamSelector";
import { useQueryClient } from "@tanstack/react-query";
import CustomFieldsForm from "@/components/customFields/CustomFieldsForm";

interface TaskEditDrawerProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  taskId: string | null;
  initialTask?: Task;
  initialAccess?: { readOnly?: boolean; canEdit?: boolean } | null;
  initialTab?: string;
  onTaskUpdated: (task: Task) => void;
  onTaskDeleted: (taskId: string) => void;
  /** When true, renders the form inline (no Sheet wrapper) — for tabbed layouts. */
  inline?: boolean;
}

const MAX_FILES = 10;
const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20MB

// Helper: unique list, preserves order
const uniq = (arr: string[]) => Array.from(new Set(arr.filter(Boolean)));

export default function TaskEditDrawer({
  open = false,
  onOpenChange,
  taskId,
  initialTask,
  initialAccess,
  initialTab = "details",
  onTaskUpdated,
  onTaskDeleted,
  inline = false,
}: TaskEditDrawerProps) {
  const { user, workspaceRole } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { canPerformRoleOperation } = useWorkspaceSettings();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const canAssignOthers = canPerformRoleOperation("assign_workspace_members");

  const isManager =
    user?.role === "admin" ||
    workspaceRole === "owner" ||
    workspaceRole === "admin" ||
    workspaceRole === "manager";
  const isAssistant =
    !isManager;

  // Per-user access from GET /tasks/:id — read-only users keep the view
  // experience but lose every modification control.
  const [readOnly, setReadOnly] = useState(false);
  const canModify = isManager && !readOnly;

  // If the task turns out to be read-only, any mutation-only tab (assignees /
  // danger) disappears, so fall back to the details view.
  useEffect(() => {
    if (readOnly && (activeTab === "danger" || activeTab === "assignees")) {
      setActiveTab("details");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly]);

  // Start in the loading state when a task is about to be fetched, so the form can never flash (or stay) blank with default values.
  const [loading, setLoading] = useState(Boolean(taskId) && (inline || open));
  const [loadError, setLoadError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [task, setTask] = useState<Task | null>(null);
  const [activeTab, setActiveTab] = useState(initialTab);

  // Detail fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("medium");
  const [status, setStatus] = useState("pending");
  const [deadline, setDeadline] = useState<Date | undefined>();
  const [category, setCategory] = useState("");
  const [teamId, setTeamId] = useState<string | null>(null);
  const [estimatedHours, setEstimatedHours] = useState<number>(0);
  const [actualHours, setActualHours] = useState<number>(0);
  const [customFields, setCustomFields] = useState<Record<string, unknown>>({});

  // Workspace members
  const [members, setMembers] = useState<CompanyMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);

  // Assignees
  const [selectedAssigneeIds, setSelectedAssigneeIds] = useState<string[]>([]);
  const [addAssigneePick, setAddAssigneePick] = useState<string>("select");

  // Attachments
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);

  // Delete
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);

  // Confirm dialogs for destructive assignee / attachment actions
  const [assigneeToRemove, setAssigneeToRemove] = useState<any | null>(null);
  const [attachmentToRemove, setAttachmentToRemove] = useState<TaskAttachment | null>(null);

  useEffect(() => {
    if ((inline || open) && taskId) {
      setLoading(true);
      fetchTask();
      if (isManager && canAssignOthers) fetchMembers();
      setActiveTab(initialTab);
    }
    if (!inline && !open) {
      setPendingFiles([]);
      setDeleteConfirmText("");
      setAddAssigneePick("select");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, taskId, inline, canAssignOthers]);

  const fetchTask = async () => {
    if (!taskId) return;
    try {
      setLoading(true);
      setLoadError(null);
      setCustomFields({});

      const res = inline && initialTask?.id === taskId
        ? { data: { task: initialTask, access: initialAccess } }
        : await api.getTaskById(taskId);
      const t = res.data.task;
      const access = res.data.access;

      setTask(t);
      setReadOnly(access ? access.readOnly === true || access.canEdit === false : false);

      setTitle(t.title);
      setDescription(t.description || "");
      setPriority(t.priority);
      setStatus(t.status);
      setDeadline(t.deadline ? new Date(t.deadline) : undefined);
      setCategory(t.category || "");
      setTeamId(t.teamId || null);
      setEstimatedHours(t.estimatedHours || 0);
      setActualHours(t.actualHours || 0);

      // ✅ FIX: UNION primary assigneeId + assignees[]
      const multiIds = (t.assignees || []).map((u: any) => u?.id).filter(Boolean);
      const primaryId = t.assigneeId ? [t.assigneeId] : [];
      const nextIds = uniq([...primaryId, ...multiIds]);

      setSelectedAssigneeIds(nextIds);
    } catch (err: any) {
      // A failed load is NEVER treated as an empty task. Keep what was already loaded for this same task (and any edits in the
      // form); otherwise show a specific error state with a retry, and keep Save unavailable.
      if (task?.id === taskId) {
        toast({ title: "Couldn't refresh this task", description: classifyTaskLoadError(err).message, variant: "destructive" });
      } else {
        setTask(null);
        setLoadError(err);
      }
    } finally {
      setLoading(false);
    }
  };

  const fetchMembers = async () => {
    try {
      setLoadingMembers(true);

      // Use the broader team endpoint (same one CreateTaskDialog uses) so
      // managers/executives/team_members are all assignable. The narrower
      // /team/team_members endpoint sometimes returns an empty list, which
      // is why the assignee dropdown appeared blank.
      const res = await api.getCompanyTeam();
      const data = (res as any)?.data || {};

      const list: CompanyMember[] = Array.isArray(data.members)
        ? data.members
        : Array.isArray(data.team_members)
        ? data.team_members
        : [];

      const usable = list
        .filter((m) => m.status === "active")
        .filter((m) => m.user && m.user.id);

      setMembers(usable);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingMembers(false);
    }
  };

  const handleSaveDetails = async () => {
    if (!task || readOnly || saving) return; // never submit before the task has loaded; never double-submit

    try {
      setSaving(true);

      if (isAssistant) {
        const data: UpdateTaskData = { status: status as any, actualHours };
        const res = await api.updateTask(task.id, data);
        const updated = (res as any).data?.task ?? (res as any).data?.data?.task;

        setTask(updated);
        onTaskUpdated(updated);
        toast({ title: "Progress updated", description: dependencyWarningMessage((res as any).warnings) || undefined });
        return;
      }

      // Manager/executive
      if (pendingFiles.length > 0) {
        const fd = new FormData();
        fd.append("title", title);
        fd.append("description", description);
        fd.append("priority", priority);
        fd.append("status", status);
        if (deadline) fd.append("deadline", deadline.toISOString());
        fd.append("category", category);
        fd.append("teamId", teamId || "");
        if (Object.keys(customFields).length) fd.append("customFields", JSON.stringify(customFields));

        pendingFiles.forEach((f) => fd.append("files", f));

        const res = await api.updateTask(task.id, fd);
        const updated = (res as any).data?.task ?? (res as any).data?.data?.task;

        setTask(updated);
        onTaskUpdated(updated);
        setPendingFiles([]);
        toast({ title: "Task updated" });
      } else {
        const data: UpdateTaskData = {
          title,
          description,
          priority: priority as any,
          status: status as any,
          deadline: deadline?.toISOString(),
          category,
          teamId,
          customFields,
        };

        const res = await api.updateTask(task.id, data);
        const updated = (res as any).data?.task ?? (res as any).data?.data?.task;

        setTask(updated);
        onTaskUpdated(updated);
        toast({ title: "Task updated", description: dependencyWarningMessage((res as any).warnings) || undefined });
      }
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  // Add assignee (append mode)
  const handleAddAssignee = async (userId: string) => {
    if (!task || readOnly) return;
    if (!userId || userId === "select") return;

    if (selectedAssigneeIds.includes(userId)) {
      setAddAssigneePick("select");
      return;
    }

    try {
      setSaving(true);

      const res = await api.updateTask(
        task.id,
        { assigneeIds: [userId], appendAssignees: true } as any
      );

      const updated = (res as any).data?.task ?? (res as any).data?.data?.task;
      if (!updated?.id) throw new Error("Task assignment could not be confirmed. Please refresh and try again.");

      setTask(updated);

      // ✅ FIX: UNION primary assigneeId + assignees[] after save too
      const multiIds = (updated?.assignees || []).map((u: any) => u?.id).filter(Boolean);
      const primaryId = updated?.assigneeId ? [updated.assigneeId] : [];
      setSelectedAssigneeIds(uniq([...primaryId, ...multiIds]));

      onTaskUpdated(updated);
      toast({ title: "Team member added" });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
      setAddAssigneePick("select");
    }
  };

  // Remove assignee (replace mode)
  const handleRemoveAssignee = async (removeUserId: string) => {
    if (!task || readOnly) return;

    // remove from selected list, but keep primary if backend forces it
    const nextIds = selectedAssigneeIds.filter((id) => id !== removeUserId);

    try {
      setSaving(true);

      const res = await api.updateTask(
        task.id,
        { assigneeIds: nextIds, appendAssignees: false } as any
      );

      const updated = (res as any).data?.task ?? (res as any).data?.data?.task;
      if (!updated?.id) throw new Error("Task assignment could not be confirmed. Please refresh and try again.");

      setTask(updated);

      // ✅ FIX: UNION primary assigneeId + assignees[] after save too
      const multiIds = (updated?.assignees || []).map((u: any) => u?.id).filter(Boolean);
      const primaryId = updated?.assigneeId ? [updated.assigneeId] : [];
      setSelectedAssigneeIds(uniq([...primaryId, ...multiIds]));

      onTaskUpdated(updated);
      toast({ title: "Team member removed" });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  // Promote an existing assignee to be the primary assignee.
  // Uses the same updateTask endpoint by sending only `assigneeId` (no
  // assigneeIds array + no appendAssignees flag) so the secondary list is
  // preserved by the backend.
  const handleMakePrimary = async (userId: string) => {
    if (!task || !userId || readOnly) return;
    try {
      setSaving(true);
      const res = await api.updateTask(task.id, { assigneeId: userId } as any);
      const updated = (res as any).data?.task ?? (res as any).data?.data?.task;
      if (!updated?.id) throw new Error("Task assignment could not be confirmed. Please refresh and try again.");
      setTask(updated);
      const multiIds = (updated?.assignees || []).map((u: any) => u?.id).filter(Boolean);
      const primaryId = updated?.assigneeId ? [updated.assigneeId] : [];
      setSelectedAssigneeIds(uniq([...primaryId, ...multiIds]));
      onTaskUpdated(updated);
      toast({ title: "Primary assignee updated" });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (readOnly) return;
    const files = Array.from(e.target.files || []);
    const valid: File[] = [];

    for (const f of files) {
      if (f.size > MAX_FILE_SIZE) {
        toast({
          title: "File too large",
          description: `${f.name} exceeds 20MB`,
          variant: "destructive",
        });
        continue;
      }
      valid.push(f);
    }

    const total = pendingFiles.length + valid.length;
    if (total > MAX_FILES) {
      toast({
        title: "Too many files",
        description: `Maximum ${MAX_FILES} attachments per upload`,
        variant: "destructive",
      });
      return;
    }

    setPendingFiles((prev) => [...prev, ...valid]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleRemoveAttachment = async (att: TaskAttachment) => {
    if (readOnly) return;
    try {
      await api.deleteTaskAttachment(att.id);
      setTask((prev) =>
        prev ? { ...prev, attachments: prev.attachments?.filter((a) => a.id !== att.id) } : prev
      );
      await queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] === "trash" });
      toast({ title: "File moved to Trash." });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const handleDelete = async () => {
    if (!task || readOnly) return;
    try {
      setDeleting(true);
      await api.deleteTask(task.id);
      await queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] === "trash" });
      toast({ title: "Task moved to Trash." });
      onTaskDeleted(task.id);
      onOpenChange(false);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setDeleting(false);
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  // ---------- ✅ ASSIGNEE DISPLAY FIX ----------
  // Backend might return "assignees" without the primary assignee.
  // So we show: (task.assignees) + (primary user resolved from members) if missing.
  const assigneesForUI = useMemo(() => {
    const list = (task?.assignees || []) as any[];
    const primaryId = task?.assigneeId;

    if (!primaryId) return list;

    const alreadyInList = list.some((u) => u?.id === primaryId);
    if (alreadyInList) return list;

    // try resolve primary from members list
    const primaryMember = members.find((m) => m.userId === primaryId);
    if (primaryMember?.user) {
      return [{ ...primaryMember.user, id: primaryId }, ...list];
    }

    // fallback: show a minimal placeholder so user sees something
    return [{ id: primaryId, firstName: "Primary", lastName: "Assignee" }, ...list];
  }, [task?.assignees, task?.assigneeId, members]);

  const assigneeIdSet = useMemo(() => new Set(selectedAssigneeIds), [selectedAssigneeIds]);

  const availableToAdd = useMemo(() => {
    return members.filter((m) => !assigneeIdSet.has(m.userId)).sort((a, b) => (a.userId === user?.id ? -1 : b.userId === user?.id ? 1 : 0));
  }, [members, assigneeIdSet, user?.id]);

  const body = (
    <>
      {!inline && (
        <SheetHeader className="mb-4">
          <SheetTitle className="pr-8">
            <div className="flex items-center gap-2 truncate">
              <CompanyBadge company={task?.company} />
              <span className="truncate">{loading ? "Loading..." : task?.title || "Task"}</span>
              {readOnly && (
                <Badge
                  variant="outline"
                  title="You can view this task but not modify it"
                  className="shrink-0 inline-flex items-center gap-1 text-[0.625rem] font-medium text-muted-foreground border-border bg-muted/40"
                >
                  <Lock className="h-3 w-3" /> Read only
                </Badge>
              )}
            </div>
          </SheetTitle>
          <SheetDescription className="sr-only">Review and update task details, assignees, and activity.</SheetDescription>
        </SheetHeader>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : !task ? (
        <TaskLoadErrorPanel compact error={loadError ?? { statusCode: 404 }} onRetry={() => void fetchTask()} />
      ) : (
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full animate-fade-in">
          <TabsList className="w-full grid grid-cols-4 mb-4">
                <TabsTrigger value="details" className="text-xs">
                  Details
                </TabsTrigger>
                {canModify && (
                  <TabsTrigger value="assignees" className="text-xs">
                    Assignees
                  </TabsTrigger>
                )}
                {isManager && (
                  <TabsTrigger value="attachments" className="text-xs">
                    Files
                  </TabsTrigger>
                )}
                {canModify ? (
                  <TabsTrigger value="danger" className="text-xs text-destructive-text">
                    Danger
                  </TabsTrigger>
                ) : (
                  <TabsTrigger value="attachments" className="text-xs">
                    Files
                  </TabsTrigger>
                )}
              </TabsList>

              {/* Details */}
              <TabsContent value="details" className="space-y-4">
                {canModify ? (
                  <>
                    {task && (
                      <div className="rounded-lg border p-3 space-y-4">
                        <div>
                          <Label className="mb-2 block">Watchers</Label>
                          <TaskWatcherSection
                            taskId={task.id}
                            initialWatcherCount={task.watcherCount || 0}
                            initialIsWatching={!!task.isWatching}
                            initialRecentWatchers={task.recentWatchers || []}
                          />
                        </div>
                        <div>
                          <Label className="mb-2 block">Subtasks (quick)</Label>
                          <SubtaskList
                            taskId={task.id}
                            initialSubtasks={task.subtasks || []}
                            canEdit={isManager}
                            onChanged={(next) => setTask((prev) => (prev ? { ...prev, subtasks: next } : prev))}
                          />
                        </div>
                        <div>
                          <Label className="mb-2 block">Recent activity</Label>
                          <TaskActivityTimeline taskId={task.id} initialActivities={task.activities || []} maxVisible={3} />
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      <Label>Title</Label>
                      <Input value={title} onChange={(e) => setTitle(e.target.value)} />
                    </div>

                    <div className="space-y-2">
                      <Label>Description</Label>
                      <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} />
                    </div>
                    {task && <CustomFieldsForm entityType="task" entityId={task.id} value={customFields} onChange={setCustomFields} />}

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <Label>Priority</Label>
                        <Select value={priority} onValueChange={setPriority}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="low">Low</SelectItem>
                            <SelectItem value="medium">Medium</SelectItem>
                            <SelectItem value="high">High</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label>Status</Label>
                        <Select value={status} onValueChange={setStatus}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="pending">Pending</SelectItem>
                            <SelectItem value="in_progress">In Progress</SelectItem>
                            <SelectItem value="completed">Completed</SelectItem>
                            <SelectItem value="delayed">Delayed</SelectItem>
                            <SelectItem value="cancelled">Cancelled</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label>Deadline</Label>
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button
                            variant="outline"
                            className={cn(
                              "w-full justify-start text-left font-normal",
                              !deadline && "text-muted-foreground"
                            )}
                          >
                            <CalendarIcon className="mr-2 h-4 w-4" />
                            {deadline ? format(deadline, "PPP") : "Pick a date"}
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar
                            mode="single"
                            selected={deadline}
                            onSelect={setDeadline}
                            initialFocus
                            className="p-3 pointer-events-auto"
                          />
                        </PopoverContent>
                      </Popover>
                    </div>

                    <div className="space-y-2">
                      <Label>Category</Label>
                      <Input value={category} onChange={(e) => setCategory(e.target.value)} />
                      <TeamSelector
                        value={teamId}
                        onChange={setTeamId}
                        disabled={saving || !canAssignOthers}
                      />
                    </div>
                  </>
                ) : (
                  <>
                    {task && (
                      <div className="rounded-lg border p-3 space-y-4">
                        <div>
                          <Label className="mb-2 block">Watchers</Label>
                          <TaskWatcherSection
                            taskId={task.id}
                            initialWatcherCount={task.watcherCount || 0}
                            initialIsWatching={!!task.isWatching}
                            initialRecentWatchers={task.recentWatchers || []}
                          />
                        </div>
                        <div>
                          <Label className="mb-2 block">Subtasks</Label>
                          <SubtaskList
                            taskId={task.id}
                            initialSubtasks={task.subtasks || []}
                            canEdit={
                              !readOnly &&
                              !!user?.id &&
                              ((task as any).assigneeId === user.id ||
                                (Array.isArray((task as any).assignees) &&
                                  (task as any).assignees.some((a: any) => a?.id === user.id)))
                            }
                          />
                        </div>
                      </div>
                    )}

                    <div className="space-y-3 p-3 bg-muted/50 rounded-lg">
                      <h4 className="font-semibold">{task?.title}</h4>
                      {task?.description && <TaskDescriptionText description={task.description} className="text-sm text-muted-foreground whitespace-pre-wrap" />}
                      <div className="flex gap-2 flex-wrap">
                        <Badge variant="outline">{task?.priority}</Badge>
                        <Badge variant="outline">{task?.category}</Badge>
                        {task?.deadline && (
                          <Badge variant="outline">Due {new Date(task.deadline).toLocaleDateString()}</Badge>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label>Status</Label>
                      <Select value={status} onValueChange={setStatus} disabled={readOnly}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="pending">Pending</SelectItem>
                          <SelectItem value="in_progress">In Progress</SelectItem>
                          <SelectItem value="completed">Completed</SelectItem>
                          <SelectItem value="delayed">Delayed</SelectItem>
                          <SelectItem value="cancelled">Cancelled</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label>Actual Hours</Label>
                      <Input
                        type="number"
                        min={0}
                        step={0.5}
                        value={actualHours}
                        onChange={(e) => setActualHours(Number(e.target.value))}
                        disabled={readOnly}
                      />
                    </div>
                  </>
                )}

                {!readOnly && (
                  <Button onClick={handleSaveDetails} disabled={saving || !task} className="w-full">
                    {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Save Changes
                  </Button>
                )}
              </TabsContent>

              {/* Assignees */}
              {canModify && canAssignOthers && (
                <TabsContent value="assignees" className="space-y-4">
                  <div className="space-y-2">
                    <Label>Assigned team members</Label>

                    {assigneesForUI.length > 0 ? (
                      <div className="space-y-2">
                        {assigneesForUI.map((u) => (
                          <div
                            key={u.id}
                            className="flex items-center justify-between p-3 border border-border rounded-lg bg-muted/30"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-sm truncate">
                                {u.firstName} {u.lastName}
                              </p>
                              {u.email && <p className="text-xs text-muted-foreground truncate">{u.email}</p>}
                              {task?.assigneeId === u.id && (
                                <p className="text-[0.6875rem] text-muted-foreground mt-1">
                                  Primary assignee
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {task?.assigneeId !== u.id && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-8 text-xs"
                                  onClick={() => handleMakePrimary(u.id)}
                                  disabled={saving}
                                  title="Make primary assignee"
                                >
                                  Make primary
                                </Button>
                              )}
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-destructive-text"
                                onClick={() => setAssigneeToRemove(u)}
                                disabled={saving}
                                title="Remove"
                              >
                                <UserMinus className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">No assignees yet</p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label>Add team member</Label>

                    {loadingMembers ? (
                      <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
                        <Loader2 className="h-4 w-4 animate-spin" /> Loading team members...
                      </div>
                    ) : (
                      <Select
                        value={addAssigneePick}
                        onValueChange={(v) => {
                          setAddAssigneePick(v);
                          if (v && v !== "select") handleAddAssignee(v);
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select a team member" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="select">Select...</SelectItem>
                          {availableToAdd.map((m) => (
                            <SelectItem key={m.userId} value={m.userId}>
                              {memberLabel(m, user?.id)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                </TabsContent>
              )}

              {/* Attachments */}
              <TabsContent value="attachments" className="space-y-4">
                {task?.attachments && task.attachments.length > 0 && (
                  <div className="space-y-2">
                    <Label>Current Attachments</Label>
                    <div className="space-y-2">
                      {task.attachments.map((att) => (
                        <div
                          key={att.id}
                          className="flex items-center justify-between p-2 border border-border rounded-lg"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium truncate">{att.fileName}</p>
                              <p className="text-xs text-muted-foreground">{formatFileSize(att.fileSize)}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1">
                            {att.source === "google-drive" && att.webViewLink ? (
                              <Button variant="ghost" size="icon" className="h-7 w-7" asChild>
                                <a href={att.webViewLink} target="_blank" rel="noopener noreferrer">
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                              </Button>
                            ) : (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                title="Download"
                                onClick={async () => {
                                  if (!taskId || !att.id) return;
                                  try {
                                    // Phase 2: backend streams bytes — create ephemeral object URL
                                    const { blob, fileName: serverName } = await api.downloadTaskAttachment(taskId, att.id);
                                    triggerBlobDownload(blob, serverName || att.fileName || "download");
                                  } catch (err: any) {
                                    const code = err?.statusCode ?? err?.status;
                                    toast({
                                      title: code === 403 ? "Access denied" : code === 404 ? "File not found" : "Download failed",
                                      description: code === 403 ? "You don't have access to this file." : code === 404 ? "This file is no longer available." : err?.message || "Please try again",
                                      variant: "destructive",
                                    });
                                  }
                                }}
                              >
                                <Download className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {canModify && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-destructive-text"
                                onClick={() => setAttachmentToRemove(att)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {canModify && (
                  <div className="space-y-2">
                    <Label>Upload New</Label>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.jpg,.jpeg,.png,.webp,.gif"
                      onChange={handleFileSelect}
                    />
                    <Button
                      variant="outline"
                      className="w-full gap-2"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload className="h-4 w-4" />
                      Select Files
                    </Button>
                    <p className="text-xs text-muted-foreground">Max 10 files, 20MB each</p>

                    {pendingFiles.length > 0 && (
                      <div className="space-y-1">
                        {pendingFiles.map((f, i) => (
                          <div key={i} className="flex items-center justify-between p-2 bg-muted/50 rounded-lg">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm truncate">{f.name}</p>
                              <p className="text-xs text-muted-foreground">{formatFileSize(f.size)}</p>
                            </div>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              onClick={() => setPendingFiles((prev) => prev.filter((_, j) => j !== i))}
                            >
                              <X className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        ))}
                        <Button onClick={handleSaveDetails} disabled={saving || !task} className="w-full mt-2">
                          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                          Upload & Save
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {!canModify && (!task?.attachments || task.attachments.length === 0) && (
                  <p className="text-sm text-muted-foreground py-4 text-center">No attachments</p>
                )}
              </TabsContent>

              {/* Danger */}
              {canModify && (
                <TabsContent value="danger" className="space-y-4">
                  <div className="border border-destructive/30 rounded-lg p-4 space-y-3">
                    <div className="flex items-center gap-2 text-destructive-text">
                      <AlertTriangle className="h-5 w-5" />
                      <h3 className="font-semibold">Danger Zone</h3>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Move this task and its related content to Trash for 30 days.
                    </p>
                    <Button
                      variant="destructive"
                      className="w-full"
                      onClick={() => setDeleteDialogOpen(true)}
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      Delete Task
                    </Button>
                  </div>
                </TabsContent>
              )}
            </Tabs>
          )}
    </>
  );

  const deleteDialog = (
    <>
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Move task to Trash?</AlertDialogTitle>
            <AlertDialogDescription>
              This task, its subtasks, comments and attachments will be removed from active views and kept in Trash for 30 days. Type <strong>DELETE</strong> to confirm.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <Input
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            placeholder="Type DELETE to confirm"
          />

          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteConfirmText !== "DELETE" || deleting}
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Move to Trash
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!assigneeToRemove}
        onOpenChange={(o) => !o && setAssigneeToRemove(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove assignee?</AlertDialogTitle>
            <AlertDialogDescription>
              {assigneeToRemove
                ? `${assigneeToRemove.firstName || ""} ${assigneeToRemove.lastName || ""} will lose access to this task.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={saving}
              onClick={async () => {
                if (assigneeToRemove?.id) {
                  await handleRemoveAssignee(assigneeToRemove.id);
                }
                setAssigneeToRemove(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!attachmentToRemove}
        onOpenChange={(o) => !o && setAttachmentToRemove(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Move this file to Trash?</AlertDialogTitle>
            <AlertDialogDescription>
              {attachmentToRemove
                ? `"${attachmentToRemove.fileName}" will be moved to Trash for 30 days.`
                : ""}
              {(attachmentToRemove as any)?.source === "google-drive" && " The original Google Drive file will not be deleted."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (attachmentToRemove) {
                  await handleRemoveAttachment(attachmentToRemove);
                }
                setAttachmentToRemove(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  if (inline) {
    return (
      <div className="h-full overflow-y-auto p-4">
        {body}
        {deleteDialog}
      </div>
    );
  }

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="right" className="w-full sm:max-w-lg overflow-y-auto">
          {body}
        </SheetContent>
      </Sheet>
      {deleteDialog}
    </>
  );
}
