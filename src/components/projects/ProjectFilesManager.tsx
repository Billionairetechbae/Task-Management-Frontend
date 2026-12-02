import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, Check, ClipboardCheck, Copy, Download, Eye, FileText, Folder, FolderPlus, Link2, Loader2, MessageSquare, Pencil, Plus, Send, Trash2, Upload } from "lucide-react";
import { api, triggerBlobDownload, type Folder as ProjectFolder, type FolderFile, type ProjectFileListing, type ProjectFolderReview, type ProjectFolderReviewer } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import FileViewer, { type FileViewerFile } from "@/components/FileViewer";
import { formatTaskDeadline } from "@/components/dashboard/TaskComponents";

interface ProjectFilesManagerProps {
  projectId: string;
  workspaceId: string;
  canCreateReviewTask?: boolean;
  onTaskCreated?: () => void;
}

type EditTarget =
  | { type: "folder"; action: "rename" | "move"; id: string; name: string; folderId: string }
  | { type: "file"; action: "rename" | "move"; id: string; name: string; folderId: string };

function getErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") return error.message;
  return fallback;
}

export default function ProjectFilesManager({ projectId, workspaceId, canCreateReviewTask = false, onTaskCreated }: ProjectFilesManagerProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const routeFolderId = searchParams.get("folder");
  const inputRef = useRef<HTMLInputElement>(null);
  const [listing, setListing] = useState<ProjectFileListing | null>(null);
  const [folderId, setFolderId] = useState<string | null>(routeFolderId);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const [editValue, setEditValue] = useState("");
  const [editFolderId, setEditFolderId] = useState("");
  const [preview, setPreview] = useState<FileViewerFile | null>(null);
  const [reviews, setReviews] = useState<ProjectFolderReview[]>([]);
  const [reviewers, setReviewers] = useState<ProjectFolderReviewer[]>([]);
  const [reviewsOpen, setReviewsOpen] = useState(false);
  const [requestReviewOpen, setRequestReviewOpen] = useState(false);
  const [requestReviewerIds, setRequestReviewerIds] = useState<string[]>([]);
  const [requestMessage, setRequestMessage] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskReviewerId, setTaskReviewerId] = useState("");
  const [taskDeadline, setTaskDeadline] = useState("");
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, string>>({});
  const [reviewFileTargets, setReviewFileTargets] = useState<Record<string, string>>({});

  const loadFiles = useCallback(async (requestedFolderId?: string) => {
    setLoading(true);
    try {
      const response = await api.listProjectFiles(projectId, requestedFolderId);
      setListing(response.data);
      if (!requestedFolderId) setFolderId(response.data.folder.id);
    } catch (error: unknown) {
      toast({ title: "Could not load project files", description: getErrorMessage(error, "Please try again."), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [projectId, toast]);

  useEffect(() => {
    setFolderId(routeFolderId);
    setListing(null);
    void loadFiles(routeFolderId || undefined);
  }, [loadFiles, routeFolderId]);

  const navigateToFolder = (nextFolderId: string) => {
    setFolderId(nextFolderId);
    const next = new URLSearchParams(searchParams);
    next.set("folder", nextFolderId);
    setSearchParams(next, { replace: true });
  };

  useEffect(() => () => {
    if (preview?.fileUrl.startsWith("blob:")) URL.revokeObjectURL(preview.fileUrl);
  }, [preview]);

  const folderById = useMemo(() => new Map((listing?.folderOptions || []).map((folder) => [folder.id, folder])), [listing?.folderOptions]);
  const moveableFolders = useCallback((target: EditTarget) => {
    const rootId = listing?.rootFolder.id;
    return (listing?.folderOptions || []).filter((candidate) => {
      if (target.type === "file") return candidate.id !== target.folderId;
      if (candidate.id === target.id) return false;
      let parentId = candidate.parentId;
      while (parentId) {
        if (parentId === target.id) return false;
        parentId = folderById.get(parentId)?.parentId || null;
      }
      return candidate.id === rootId || Boolean(candidate.parentId);
    });
  }, [folderById, listing?.folderOptions, listing?.rootFolder.id]);

  const createFolder = async () => {
    const name = newFolderName.trim();
    if (!name || !folderId) return;
    setBusy(true);
    try {
      await api.createProjectFolder(projectId, { name, parentId: folderId });
      setNewFolderName("");
      setNewFolderOpen(false);
      await loadFiles(folderId);
      toast({ title: "Folder created" });
    } catch (error: unknown) {
      toast({ title: "Could not create folder", description: getErrorMessage(error, "Please try again."), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length || !folderId) return;
    setBusy(true);
    try {
      await api.uploadProjectFiles(projectId, folderId, Array.from(files));
      await loadFiles(folderId);
      toast({ title: "Files uploaded", description: `${files.length} file${files.length === 1 ? "" : "s"} added to this project.` });
    } catch (error: unknown) {
      toast({ title: "Upload failed", description: getErrorMessage(error, "Please try again."), variant: "destructive" });
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const openEdit = (target: EditTarget) => {
    setEditTarget(target);
    setEditValue(target.name);
    const destinations = target.action === "move" ? moveableFolders(target) : [];
    setEditFolderId(target.action === "move"
      ? destinations.find((folder) => folder.id !== target.folderId)?.id || ""
      : target.folderId);
  };

  const saveEdit = async () => {
    if (!editTarget || !folderId) return;
    setBusy(true);
    try {
      if (editTarget.type === "folder") {
        await api.updateProjectFolder(projectId, editTarget.id, editTarget.action === "rename"
          ? { name: editValue.trim() }
          : { parentId: editFolderId });
      } else {
        await api.updateProjectFile(projectId, editTarget.id, editTarget.action === "rename"
          ? { fileName: editValue.trim() }
          : { folderId: editFolderId });
      }
      setEditTarget(null);
      await loadFiles(folderId);
      toast({ title: editTarget.action === "rename" ? "Name updated" : "Item moved" });
    } catch (error: unknown) {
      toast({ title: "Could not update item", description: getErrorMessage(error, "Please try again."), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const removeFile = async (file: FolderFile) => {
    if (!folderId || !window.confirm(`Move "${file.fileName}" to Trash?`)) return;
    setBusy(true);
    try {
      await api.deleteProjectFile(projectId, file.id);
      await loadFiles(folderId);
      toast({ title: "File moved to Trash" });
    } catch (error: unknown) {
      toast({ title: "Could not delete file", description: getErrorMessage(error, "Please try again."), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const removeFolder = async (folder: ProjectFolder) => {
    if (!folderId || !window.confirm(`Move "${folder.name}" and its contents to Trash?`)) return;
    setBusy(true);
    try {
      await api.deleteProjectFolder(projectId, folder.id);
      await loadFiles(folderId);
      toast({ title: "Folder moved to Trash" });
    } catch (error: unknown) {
      toast({ title: "Could not delete folder", description: getErrorMessage(error, "Please try again."), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const downloadFile = async (file: FolderFile) => {
    try {
      const result = await api.downloadDriveFile(file.id);
      triggerBlobDownload(result.blob, result.fileName || file.fileName);
    } catch (error: unknown) {
      toast({ title: "Download failed", description: getErrorMessage(error, "You may no longer have access to this file."), variant: "destructive" });
    }
  };

  const previewFile = async (file: FolderFile) => {
    try {
      const result = await api.downloadDriveFile(file.id);
      setPreview({
        fileUrl: URL.createObjectURL(result.blob),
        blob: result.blob,
        fileName: result.fileName || file.fileName,
        fileType: result.contentType || file.fileType,
        fileSize: file.fileSize,
      });
    } catch (error: unknown) {
      toast({ title: "Preview failed", description: getErrorMessage(error, "You may no longer have access to this file."), variant: "destructive" });
    }
  };

  const folderPath = (targetFolderId: string) => {
    const params = new URLSearchParams();
    params.set("workspace", workspaceId);
    params.set("folder", targetFolderId);
    return `/projects/${encodeURIComponent(projectId)}?${params.toString()}`;
  };

  const copyFolderLink = async (targetFolderId: string) => {
    try {
      await navigator.clipboard.writeText(new URL(folderPath(targetFolderId), window.location.origin).toString());
      toast({ title: "Folder link copied" });
    } catch (error: unknown) {
      toast({ title: "Could not copy folder link", description: getErrorMessage(error, "Clipboard access is unavailable."), variant: "destructive" });
    }
  };

  const loadReviewers = async (): Promise<ProjectFolderReviewer[] | null> => {
    try {
      const response = await api.listProjectFolderReviewers(projectId);
      setReviewers(response.data.reviewers);
      return response.data.reviewers;
    } catch (error: unknown) {
      toast({ title: "Could not load reviewers", description: getErrorMessage(error, "Please try again."), variant: "destructive" });
      return null;
    }
  };

  const loadReviews = async (targetFolderId: string) => {
    try {
      const response = await api.listProjectFolderReviews(projectId, targetFolderId);
      setReviews(response.data.reviews);
    } catch (error: unknown) {
      setReviews([]);
      toast({ title: "Could not load folder reviews", description: getErrorMessage(error, "Please try again."), variant: "destructive" });
    }
  };

  const openRequestReview = async () => {
    const eligible = await loadReviewers();
    if (!eligible) return;
    if (!eligible.length) {
      toast({ title: "No eligible reviewers", description: "Add an authorized project reviewer before requesting a review.", variant: "destructive" });
      return;
    }
    setRequestReviewerIds([]);
    setRequestMessage("");
    setRequestReviewOpen(true);
  };

  const openReviewHistory = async () => {
    if (!listing?.folder.id) return;
    await loadReviews(listing.folder.id);
    setReviewsOpen(true);
  };

  const submitReviewRequest = async () => {
    if (!listing?.folder.id || !requestReviewerIds.length) return;
    setReviewBusy(true);
    try {
      await api.requestProjectFolderReview(projectId, listing.folder.id, {
        reviewerIds: requestReviewerIds,
        message: requestMessage.trim() || undefined,
      });
      setRequestReviewOpen(false);
      await loadReviews(listing.folder.id);
      setReviewsOpen(true);
      toast({ title: "Review requested" });
    } catch (error: unknown) {
      toast({ title: "Could not request review", description: getErrorMessage(error, "Please try again."), variant: "destructive" });
    } finally {
      setReviewBusy(false);
    }
  };

  const addReviewComment = async (review: ProjectFolderReview) => {
    const content = reviewDrafts[review.id]?.trim() || "";
    if (!content) return;
    setReviewBusy(true);
    try {
      await api.addProjectFolderReviewComment(projectId, review.folderId, review.id, {
        content,
        fileId: reviewFileTargets[review.id] || undefined,
      });
      setReviewDrafts((current) => ({ ...current, [review.id]: "" }));
      setReviewFileTargets((current) => ({ ...current, [review.id]: "" }));
      await loadReviews(review.folderId);
      toast({ title: "Comment added" });
    } catch (error: unknown) {
      toast({ title: "Could not add comment", description: getErrorMessage(error, "Please try again."), variant: "destructive" });
    } finally {
      setReviewBusy(false);
    }
  };

  const updateReview = async (review: ProjectFolderReview, status: ProjectFolderReview["status"]) => {
    const comment = reviewDrafts[review.id]?.trim() || "";
    if (status === "changes_requested" && !comment) {
      toast({ title: "Feedback required", description: "Add a comment describing the requested changes.", variant: "destructive" });
      return;
    }
    setReviewBusy(true);
    try {
      await api.updateProjectFolderReview(projectId, review.folderId, review.id, { status, comment: comment || undefined });
      setReviewDrafts((current) => ({ ...current, [review.id]: "" }));
      await loadReviews(review.folderId);
      toast({ title: status === "approved" ? "Review approved" : status === "changes_requested" ? "Changes requested" : "Review resubmitted" });
    } catch (error: unknown) {
      toast({ title: "Could not update review", description: getErrorMessage(error, "Please try again."), variant: "destructive" });
    } finally {
      setReviewBusy(false);
    }
  };

  const openTaskDialog = async () => {
    const eligible = await loadReviewers();
    if (!eligible) return;
    if (!eligible.length) {
      toast({ title: "No eligible reviewers", description: "Add an authorized reviewer before creating a review task.", variant: "destructive" });
      return;
    }
    setTaskTitle(`Review ${listing?.folder.name || "project folder"}`);
    setTaskReviewerId("");
    setTaskDeadline("");
    setTaskDialogOpen(true);
  };

  const createReviewTask = async () => {
    if (!listing?.folder.id || !taskTitle.trim() || !taskReviewerId) return;
    setReviewBusy(true);
    try {
      await api.createProjectTask(projectId, {
        title: taskTitle.trim(),
        description: `Review the project folder and leave feedback.\n\nFolder link: ${folderPath(listing.folder.id)}`,
        priority: "medium",
        assigneeId: taskReviewerId,
        ...(taskDeadline ? { deadline: taskDeadline } : {}),
      });
      setTaskDialogOpen(false);
      onTaskCreated?.();
      toast({ title: "Review task created" });
    } catch (error: unknown) {
      toast({ title: "Could not create review task", description: getErrorMessage(error, "Please try again."), variant: "destructive" });
    } finally {
      setReviewBusy(false);
    }
  };

  const canEditFile = (file: FolderFile) => listing?.permissions.canManage || String(file.uploadedBy) === String(user?.id);

  return (
    <section className="space-y-3" aria-label="Project files">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">Project Files</h3>
          <p className="text-xs text-muted-foreground">Private files and folders for this project.</p>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          {listing && <Button size="sm" variant="outline" className="h-8" onClick={() => void copyFolderLink(listing.folder.id)}><Copy className="mr-1.5 h-3.5 w-3.5" />Copy link</Button>}
          {listing && <Button size="sm" variant="outline" className="h-8" onClick={() => void openRequestReview()}><MessageSquare className="mr-1.5 h-3.5 w-3.5" />Request review</Button>}
          {listing && <Button size="sm" variant="outline" className="h-8" onClick={() => void openReviewHistory()}><ClipboardCheck className="mr-1.5 h-3.5 w-3.5" />Reviews</Button>}
          {listing && canCreateReviewTask && <Button size="sm" variant="outline" className="h-8" onClick={() => void openTaskDialog()}><Plus className="mr-1.5 h-3.5 w-3.5" />Review task</Button>}
          {listing?.permissions.canManage && <Button size="sm" variant="outline" className="h-8" onClick={() => setNewFolderOpen(true)} disabled={busy}><FolderPlus className="mr-1.5 h-3.5 w-3.5" />New folder</Button>}
          {listing?.permissions.canUpload && <Button size="sm" className="h-8" onClick={() => inputRef.current?.click()} disabled={busy}><Upload className="mr-1.5 h-3.5 w-3.5" />Upload</Button>}
          <input ref={inputRef} type="file" multiple className="hidden" onChange={(event) => void uploadFiles(event.target.files)} />
        </div>
      </header>

      {listing && (
        <nav className="flex flex-wrap items-center gap-1 text-xs" aria-label="Project folder breadcrumbs">
          {listing.breadcrumbs.map((crumb, index) => (
            <span key={crumb.id} className="inline-flex items-center gap-1">
              {index > 0 && <span className="text-muted-foreground">/</span>}
              <button type="button" className={index === listing.breadcrumbs.length - 1 ? "font-medium" : "text-primary-text hover:underline"} onClick={() => navigateToFolder(crumb.id)}>{crumb.name}</button>
            </span>
          ))}
        </nav>
      )}

      {loading ? <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading project files…</p>
        : !listing ? <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Project files are unavailable. Try refreshing.</div>
          : <>
            <div className="divide-y rounded-lg border">
              {listing.folder.id !== listing.rootFolder.id && (
                <button type="button" className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-muted/40" onClick={() => navigateToFolder(listing.breadcrumbs.at(-2)?.id || listing.rootFolder.id)}>
                  <ArrowLeft className="h-4 w-4 text-muted-foreground" />Parent folder
                </button>
              )}
              {listing.folders.map((folder) => (
                <div key={folder.id} className="flex items-center gap-2 px-3 py-2">
                  <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm hover:text-primary-text" onClick={() => navigateToFolder(folder.id)}>
                    <Folder className="h-4 w-4 shrink-0 text-primary-text" /><span className="truncate">{folder.name}</span>
                  </button>
                  <Button type="button" size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label={`Copy link to ${folder.name}`} onClick={() => void copyFolderLink(folder.id)}><Link2 className="h-3.5 w-3.5" /></Button>
                  {listing.permissions.canManage && <>
                    <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={`Rename ${folder.name}`} onClick={() => openEdit({ type: "folder", action: "rename", id: folder.id, name: folder.name, folderId: folder.parentId || listing.rootFolder.id })}><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={`Move ${folder.name}`} onClick={() => openEdit({ type: "folder", action: "move", id: folder.id, name: folder.name, folderId: folder.parentId || listing.rootFolder.id })}><ArrowLeft className="h-3.5 w-3.5 rotate-180" /></Button>
                    <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-destructive-text" aria-label={`Delete ${folder.name}`} onClick={() => void removeFolder(folder)} disabled={busy}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </>}
                </div>
              ))}
              {listing.files.map((file) => (
                <div key={file.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{file.fileName}</p>
                    <p className="text-[0.6875rem] text-muted-foreground">{file.fileType || "File"} · {formatTaskDeadline(file.createdAt)}</p>
                  </div>
                  <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={`Preview ${file.fileName}`} onClick={() => void previewFile(file)}><Eye className="h-3.5 w-3.5" /></Button>
                  <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={`Download ${file.fileName}`} onClick={() => void downloadFile(file)}><Download className="h-3.5 w-3.5" /></Button>
                  {canEditFile(file) && <>
                    <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={`Rename ${file.fileName}`} onClick={() => openEdit({ type: "file", action: "rename", id: file.id, name: file.fileName, folderId: file.folderId })}><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={`Move ${file.fileName}`} onClick={() => openEdit({ type: "file", action: "move", id: file.id, name: file.fileName, folderId: file.folderId })} disabled={listing.folderOptions.length < 2}><ArrowLeft className="h-3.5 w-3.5 rotate-180" /></Button>
                    <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-destructive-text" aria-label={`Delete ${file.fileName}`} onClick={() => void removeFile(file)} disabled={busy}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </>}
                </div>
              ))}
              {!listing.folders.length && !listing.files.length && <p className="px-3 py-8 text-center text-sm text-muted-foreground">This folder is empty.</p>}
            </div>
          </>}

      <Dialog open={newFolderOpen} onOpenChange={setNewFolderOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create project folder</DialogTitle><DialogDescription>The folder will be visible only to members who can access this project.</DialogDescription></DialogHeader>
          <Input autoFocus value={newFolderName} onChange={(event) => setNewFolderName(event.target.value)} maxLength={255} placeholder="Folder name" onKeyDown={(event) => event.key === "Enter" && void createFolder()} />
          <DialogFooter><Button variant="outline" onClick={() => setNewFolderOpen(false)}>Cancel</Button><Button onClick={() => void createFolder()} disabled={!newFolderName.trim() || busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}Create folder</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={requestReviewOpen} onOpenChange={setRequestReviewOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Request folder review</DialogTitle>
            <DialogDescription>Choose authorized project reviewers for “{listing?.folder.name}”. They will receive a notification linking to this folder.</DialogDescription>
          </DialogHeader>
          <div className="max-h-56 space-y-1 overflow-y-auto">
            {reviewers.map((reviewer) => {
              const selected = requestReviewerIds.includes(reviewer.userId);
              return <Button key={reviewer.userId} type="button" variant={selected ? "default" : "outline"} className="w-full justify-start" onClick={() => setRequestReviewerIds((ids) => selected ? ids.filter((id) => id !== reviewer.userId) : [...ids, reviewer.userId])}>
                <span className="truncate">{reviewer.firstName} {reviewer.lastName}</span>
                <span className="ml-auto pl-2 text-xs opacity-75">{reviewer.projectRole || reviewer.workspaceRole}</span>
                {selected && <Check className="ml-2 h-4 w-4 shrink-0" />}
              </Button>;
            })}
          </div>
          <Textarea value={requestMessage} onChange={(event) => setRequestMessage(event.target.value)} maxLength={2000} placeholder="Optional message for the reviewers" />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRequestReviewOpen(false)}>Cancel</Button>
            <Button type="button" onClick={() => void submitReviewRequest()} disabled={reviewBusy || !requestReviewerIds.length}>{reviewBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}Send request</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={reviewsOpen} onOpenChange={setReviewsOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Folder reviews</DialogTitle>
            <DialogDescription>Review comments and decisions for “{listing?.folder.name}”.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {reviews.length ? reviews.map((review) => {
              const isRequester = String(review.requesterId) === String(user?.id);
              const isAssignedReviewer = review.reviewerIds.some((reviewerId) => String(reviewerId) === String(user?.id));
              const statusLabel = review.status === "approved" ? "Approved" : review.status === "changes_requested" ? "Changes requested" : "Pending review";
              return <article key={review.id} className="space-y-3 rounded-lg border p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{statusLabel}</p>
                    <p className="text-xs text-muted-foreground">Requested by {review.requester?.name || "Project member"} · {review.reviewers.map((reviewer) => reviewer.name).join(", ")}</p>
                  </div>
                  <span className="rounded-full bg-muted px-2 py-1 text-[0.6875rem]">{statusLabel}</span>
                </div>
                <ol className="space-y-2 border-l pl-3">
                  {review.history.map((event, index) => {
                    const eventLabel = event.action === "requested" ? "Review requested" : event.action === "changes_requested" ? "Changes requested" : event.action === "resubmitted" ? "Review resubmitted" : event.action === "approved" ? "Review approved" : "Comment";
                    const fileName = event.fileId ? listing?.files.find((file) => file.id === event.fileId)?.fileName : null;
                    return <li key={`${event.createdAt}-${index}`} className="text-xs">
                      <p className="font-medium">{eventLabel} · {event.actor?.name || "Project member"}</p>
                      {event.comment && <p className="mt-0.5 whitespace-pre-wrap text-muted-foreground">{event.comment}</p>}
                      {fileName && <p className="mt-0.5 text-muted-foreground">File: {fileName}</p>}
                      <p className="mt-0.5 text-[0.625rem] text-muted-foreground">{formatTaskDeadline(event.createdAt)}</p>
                    </li>;
                  })}
                </ol>
                {(isRequester || isAssignedReviewer) && (
                  <div className="space-y-2 border-t pt-3">
                    <Select value={reviewFileTargets[review.id] || "folder"} onValueChange={(value) => setReviewFileTargets((current) => ({ ...current, [review.id]: value === "folder" ? "" : value }))}>
                      <SelectTrigger aria-label="Comment location"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="folder">Folder comment</SelectItem>
                        {listing?.files.map((file) => <SelectItem key={file.id} value={file.id}>{file.fileName}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Textarea value={reviewDrafts[review.id] || ""} onChange={(event) => setReviewDrafts((current) => ({ ...current, [review.id]: event.target.value }))} maxLength={4000} placeholder="Add feedback or a comment" />
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button type="button" size="sm" variant="outline" onClick={() => void addReviewComment(review)} disabled={reviewBusy || !reviewDrafts[review.id]?.trim()}>Add comment</Button>
                      {isAssignedReviewer && review.status === "pending_review" && <>
                        <Button type="button" size="sm" variant="outline" onClick={() => void updateReview(review, "changes_requested")} disabled={reviewBusy || !reviewDrafts[review.id]?.trim()}>Request changes</Button>
                        <Button type="button" size="sm" onClick={() => void updateReview(review, "approved")} disabled={reviewBusy}><Check className="mr-1.5 h-3.5 w-3.5" />Approve</Button>
                      </>}
                      {isRequester && review.status === "changes_requested" && <Button type="button" size="sm" onClick={() => void updateReview(review, "pending_review")} disabled={reviewBusy}>Resubmit for review</Button>}
                    </div>
                  </div>
                )}
              </article>;
            }) : <p className="py-6 text-center text-sm text-muted-foreground">No reviews have been requested for this folder.</p>}
          </div>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setReviewsOpen(false)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={taskDialogOpen} onOpenChange={setTaskDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Create folder review task</DialogTitle><DialogDescription>The task will be created in this project and include a secure link to the current folder.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <Input value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} maxLength={255} aria-label="Task title" />
            <Select value={taskReviewerId} onValueChange={setTaskReviewerId}>
              <SelectTrigger aria-label="Assigned reviewer"><SelectValue placeholder="Assign reviewer" /></SelectTrigger>
              <SelectContent>{reviewers.map((reviewer) => <SelectItem key={reviewer.userId} value={reviewer.userId}>{reviewer.firstName} {reviewer.lastName}</SelectItem>)}</SelectContent>
            </Select>
            <Input type="date" value={taskDeadline} onChange={(event) => setTaskDeadline(event.target.value)} aria-label="Task deadline" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setTaskDialogOpen(false)}>Cancel</Button>
            <Button type="button" onClick={() => void createReviewTask()} disabled={reviewBusy || !taskTitle.trim() || !taskReviewerId}>{reviewBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}Create task</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editTarget} onOpenChange={(open) => !open && setEditTarget(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editTarget?.action === "rename" ? "Rename item" : "Move item"}</DialogTitle><DialogDescription>Changes apply only within this project’s file space.</DialogDescription></DialogHeader>
          {editTarget?.action === "rename"
            ? <Input autoFocus value={editValue} onChange={(event) => setEditValue(event.target.value)} maxLength={255} aria-label="New name" />
            : <Select value={editFolderId} onValueChange={setEditFolderId}><SelectTrigger aria-label="Destination folder"><SelectValue placeholder="Choose a destination" /></SelectTrigger><SelectContent>{editTarget && moveableFolders(editTarget).map((folder) => <SelectItem key={folder.id} value={folder.id}>{folder.id === listing?.rootFolder.id ? "Project root" : folder.name}</SelectItem>)}</SelectContent></Select>}
          <DialogFooter><Button variant="outline" onClick={() => setEditTarget(null)}>Cancel</Button><Button onClick={() => void saveEdit()} disabled={busy || (editTarget?.action === "rename" && !editValue.trim())}>Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <FileViewer file={preview} onClose={() => setPreview(null)} />
    </section>
  );
}
