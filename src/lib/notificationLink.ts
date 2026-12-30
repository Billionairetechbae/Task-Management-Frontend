import { Notification } from "@/lib/api";
import { teamSubtaskPath, teamTaskPath, taskWorkbenchPath } from "@/lib/taskExecutionRoutes";

/**
 * Resolve a navigation target for a given notification.
 * Looks at notification.data for known IDs (taskId, projectId, etc.)
 * and falls back by notification type.
 */
export function getNotificationLink(n: Notification): string {
  const d: any = n?.data || {};

  if (n?.type === "appreciation_milestone") return "/notifications";

  if (d.action === "review_task" && d.taskId) return `${taskWorkbenchPath(encodeURIComponent(d.taskId))}#task-review`;
  if (d.action === "project_folder_review" && d.projectId && d.folderId) {
    const params = new URLSearchParams();
    if (d.companyId || n.companyId) params.set("workspace", String(d.companyId || n.companyId));
    params.set("folder", String(d.folderId));
    if (d.fileId) params.set("file", String(d.fileId));
    return `/projects/${encodeURIComponent(String(d.projectId))}?${params.toString()}`;
  }

  // Direct identifiers in data payload
  if (d.subtaskId && d.parentTaskId && d.teamId) return teamSubtaskPath(d.teamId, d.parentTaskId, d.subtaskId);
  if ((d.parentTaskId || d.parent_task_id) && d.teamId && (d.taskId || d.task_id)) return teamSubtaskPath(d.teamId, d.parentTaskId || d.parent_task_id, d.taskId || d.task_id);
  if (d.taskId && d.teamId) return teamTaskPath(d.teamId, d.taskId);
  if (d.task_id && d.teamId) return teamTaskPath(d.teamId, d.task_id);
  if (d.taskId) return taskWorkbenchPath(d.taskId);
  if (d.task_id) return taskWorkbenchPath(d.task_id);
  if (d.projectId) return `/projects/${d.projectId}`;
  if (d.project_id) return `/projects/${d.project_id}`;
  if (d.inviteToken) return `/invite/${d.inviteToken}`;
  if (d.invite_token) return `/invite/${d.invite_token}`;
  if (d.requestId && (n.type || "").includes("access")) return "/workspace-access";
  if (n.type === "workspace_join_requested" && d.requestId) return `/settings/workspace/join-requests?workspaceId=${encodeURIComponent(d.companyId || n.companyId || "")}&requestId=${encodeURIComponent(d.requestId)}`;
  if (n.type === "workspace_join_decided") return d.status === "approved" ? `/dashboard?workspaceId=${encodeURIComponent(d.companyId || n.companyId || "")}` : "/onboarding/workspace";
  if (d.assistanceRequestId) return "/assistance-requests";

  // Type-based fallbacks
  const type = (n.type || "").toLowerCase();
  if (type.includes("task")) return "/tasks/all";
  if (type.includes("project")) return "/projects";
  if (type.includes("chat") || type.includes("message") || type.includes("comment")) {
    if (d.taskId) return `/task-details/${d.taskId}`;
    return "/notifications";
  }
  if (type.includes("invite")) return "/team-management";
  if (type.includes("access")) return "/workspace-access";
  if (type.includes("assistance")) return "/assistance-requests";
  if (type === "welcome") return "/dashboard";

  return "/notifications";
}
