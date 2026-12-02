import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  ClipboardCheck,
  Copy,
  Download,
  Eye,
  Folder,
  FolderPlus,
  Image as ImageIcon,
  Link2,
  Loader2,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  Send,
  Trash2,
  Upload,
} from "lucide-react";
import {
  api,
  triggerBlobDownload,
  type Folder as ProjectFolder,
  type FolderFile,
  type ProjectFileListing,
  type ProjectFolderReview,
  type ProjectFolderReviewer,
} from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { usePreviewBlobUrl } from "@/hooks/usePreviewBlobUrl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import FileViewer, { type FileViewerFile } from "@/components/FileViewer";
import { formatTaskDeadline } from "@/components/dashboard/TaskComponents";
import { getFileIcon } from "@/utils/fileIcons";

interface ProjectFilesManagerProps {
  projectId: string;
  workspaceId: string;
  canCreateReviewTask?: boolean;
  onTaskCreated?: () => void;
}

type EditTarget =
  | { type: "folder"; action: "rename" | "move"; id: string; name: string; folderId: string }
  | { type: "file"; action: "rename" | "move"; id: string; name: string; folderId: string };

interface ReviewTarget {
  folderId: string;
  folderName: string;
  fileId?: string;
  fileName?: string;
}

function getErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") return error.message;
  return fallback;
}

function isImageFile(file: FolderFile) {
  return file.fileType.toLowerCase().startsWith("image/")
    || /\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(file.fileName);
}

function ProjectImageThumbnail({ file, onOpen }: { file: FolderFile; onOpen: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setState("loading");
    setUrl(null);
    api.downloadDriveFile(file.id)
      .then(({ blob }) => {
        objectUrl = URL.createObjectURL(blob);
        if (active) {
          setUrl(objectUrl);
          setState("ready");
        } else {
          URL.revokeObjectURL(objectUrl);
        }
      })
      .catch(() => {
        if (active) setState("error");
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.id]);

  return (
    <button
      type="button"
      className="relative block aspect-square w-full overflow-hidden bg-muted/40 text-left"
      onClick={onOpen}
      aria-label={`Preview ${file.fileName}`}
    >
      {state === "loading" && (
        <span className="flex h-full flex-col items-center justify-center gap-2 text-xs text-muted-foreground" role="status">
          <Loader2 className="h-5 w-5 animate-spin" />Loading image…
        </span>
      )}
      {state === "error" && (
        <span className="flex h-full flex-col items-center justify-center gap-2 p-3 text-center text-xs text-muted-foreground" role="status">
          <ImageIcon className="h-6 w-6" />Thumbnail unavailable
        </span>
      )}
      {url && state === "ready" && (
        <img
          src={url}
          alt={file.fileName}
          className="h-full w-full object-cover transition-transform group-hover:scale-[1.02]"
          onError={() => setState("error")}
        />
      )}
      <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/0 text-white opacity-0 transition group-hover:bg-black/25 group-hover:opacity-100">
        <Eye className="h-6 w-6" aria-hidden />
      </span>
    </button>
  );
}

interface ProjectImagePreviewDialogProps {
  open: boolean;
  files: FolderFile[];
  initialFileId: string | null;
  onClose: () => void;
  onRequestReview: (file: FolderFile) => void;
  onViewReviews: (file: FolderFile) => void;
}

function ProjectImagePreviewDialog({
  open,
  files,
  initialFileId,
  onClose,
  onRequestReview,
  onViewReviews,
}: ProjectImagePreviewDialogProps) {
  const [selectedId, setSelectedId] = useState(initialFileId);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const { create, clear } = usePreviewBlobUrl();
  const currentFile = files.find((file) => file.id === selectedId) ?? null;
  const currentIndex = files.findIndex((file) => file.id === selectedId);

  useEffect(() => {
    if (open && initialFileId) setSelectedId(initialFileId);
  }, [open, initialFileId]);

  useEffect(() => {
    if (!open || !currentFile) return;
    let active = true;
    clear();
    setPreviewUrl(null);
    setPreviewBlob(null);
    setError(null);
    setLoading(true);
    api.downloadDriveFile(currentFile.id)
      .then(({ blob }) => {
        if (!active) return;
        setPreviewBlob(blob);
        setPreviewUrl(create(blob));
      })
      .catch((cause: unknown) => {
        if (active) setError(getErrorMessage(cause, "You may no longer have access to this image."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      clear();
    };
  }, [open, currentFile, create, clear, retryCount]);

  const moveTo = useCallback((index: number) => {
    const target = files[index];
    if (target) setSelectedId(target.id);
  }, [files]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, [contenteditable=true]")) return;
      event.preventDefault();
      moveTo(currentIndex + (event.key === "ArrowRight" ? 1 : -1));
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, currentIndex, moveTo]);

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      {currentFile && (
        <DialogContent className="flex max-h-[92dvh] w-[calc(100%-1rem)] max-w-6xl flex-col gap-3 overflow-hidden p-3 sm:p-5">
          <DialogHeader className="min-w-0 pr-8 text-left">
            <DialogTitle className="truncate text-base">{currentFile.fileName}</DialogTitle>
            <DialogDescription>Private project file preview. Access is checked by Admiino.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 truncate text-xs text-muted-foreground">
              Image {Math.max(currentIndex + 1, 1)} of {files.length}
            </p>
            <div className="flex flex-wrap gap-1">
              <Button type="button" size="sm" variant="outline" onClick={() => onViewReviews(currentFile)}>
                <ClipboardCheck className="mr-1.5 h-3.5 w-3.5" />Reviews
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => onRequestReview(currentFile)}>
                <MessageSquare className="mr-1.5 h-3.5 w-3.5" />Request review
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!previewBlob}
                onClick={() => previewBlob && triggerBlobDownload(previewBlob, currentFile.fileName)}
              >
                <Download className="mr-1.5 h-3.5 w-3.5" />Download
              </Button>
            </div>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-md bg-muted/40">
            {loading && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading secure preview…</p>}
            {error && (
              <div role="alert" className="max-w-md p-6 text-center">
                <ImageIcon className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
                <p className="font-medium">Preview unavailable</p>
                <p className="mt-1 text-sm text-muted-foreground">{error}</p>
                <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setRetryCount((count) => count + 1)}>Try again</Button>
              </div>
            )}
            {previewUrl && !error && (
              <img
                src={previewUrl}
                alt={currentFile.fileName}
                className="max-h-full max-w-full object-contain p-2 sm:p-4"
                onError={() => setError("This image format cannot be displayed in your browser. Download the file to view it.")}
              />
            )}
            {files.length > 1 && (
              <>
                <Button type="button" size="icon" variant="secondary" className="absolute left-2 top-1/2 -translate-y-1/2 shadow" aria-label="Previous image" disabled={currentIndex <= 0} onClick={() => moveTo(currentIndex - 1)}>
                  <ArrowLeft className="h-4 w-4" />
                </Button>
                <Button type="button" size="icon" variant="secondary" className="absolute right-2 top-1/2 -translate-y-1/2 shadow" aria-label="Next image" disabled={currentIndex < 0 || currentIndex >= files.length - 1} onClick={() => moveTo(currentIndex + 1)}>
                  <ArrowLeft className="h-4 w-4 rotate-180" />
                </Button>
              </>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}

export default function ProjectFilesManager({
  projectId,
  workspaceId,
  canCreateReviewTask = false,
  onTaskCreated,
}: ProjectFilesManagerProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const routeFolderId = searchParams.get("folder");
  const routeFileId = searchParams.get("file");
  const inputRef = useRef<HTMLInputElement>(null);
  const openedRouteFile = useRef<string | null>(null);
  const previewRequestSequence = useRef(0);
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
  const [previewSourceFileId, setPreviewSourceFileId] = useState<string | null>(null);
  const [imagePreviewFileId, setImagePreviewFileId] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewErrorFile, setPreviewErrorFile] = useState<FolderFile | null>(null);
  const [reviews, setReviews] = useState<ProjectFolderReview[]>([]);
  const [reviewTargetFiles, setReviewTargetFiles] = useState<FolderFile[]>([]);
  const [reviewTarget, setReviewTarget] = useState<ReviewTarget | null>(null);
  const [reviewers, setReviewers] = useState<ProjectFolderReviewer[]>([]);
  const [reviewsOpen, setReviewsOpen] = useState(false);
  const [requestReviewOpen, setRequestReviewOpen] = useState(false);
  const [requestReviewerIds, setRequestReviewerIds] = useState<string[]>([]);
  const [requestMessage, setRequestMessage] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [taskTarget, setTaskTarget] = useState<ReviewTarget | null>(null);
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
    next.delete("file");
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
      const returnFolderId = folder.id === folderId
        ? folder.parentId || listing?.rootFolder.id || folderId
        : folderId;
      if (folder.id === folderId) navigateToFolder(returnFolderId);
      else await loadFiles(returnFolderId);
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

  const openFilePreview = useCallback(async (file: FolderFile) => {
    const requestId = ++previewRequestSequence.current;
    setPreviewError(null);
    setPreviewErrorFile(null);
    setPreview(null);
    setPreviewSourceFileId(file.id);
    if (isImageFile(file)) {
      setPreviewLoading(false);
      setImagePreviewFileId(file.id);
      return;
    }
    setPreviewLoading(true);
    try {
      const result = await api.downloadDriveFile(file.id);
      if (requestId !== previewRequestSequence.current) return;
      setPreview({
        fileUrl: URL.createObjectURL(result.blob),
        blob: result.blob,
        fileName: result.fileName || file.fileName,
        fileType: result.contentType || file.fileType,
        fileSize: file.fileSize,
      });
    } catch (error: unknown) {
      if (requestId === previewRequestSequence.current) {
        setPreviewError(getErrorMessage(error, "You may no longer have access to this file."));
        setPreviewErrorFile(file);
      }
    } finally {
      if (requestId === previewRequestSequence.current) setPreviewLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!routeFileId) {
      openedRouteFile.current = null;
      return;
    }
    const file = listing?.files.find((item) => item.id === routeFileId);
    if (!file || openedRouteFile.current === routeFileId) return;
    openedRouteFile.current = routeFileId;
    void openFilePreview(file);
  }, [listing?.files, openFilePreview, routeFileId]);

  const folderPath = (targetFolderId: string, fileId?: string) => {
    const params = new URLSearchParams();
    params.set("workspace", workspaceId);
    params.set("folder", targetFolderId);
    if (fileId) params.set("file", fileId);
    return `/projects/${encodeURIComponent(projectId)}?${params.toString()}`;
  };

  const copyLink = async (targetFolderId: string, fileId?: string) => {
    try {
      await navigator.clipboard.writeText(new URL(folderPath(targetFolderId, fileId), window.location.origin).toString());
      toast({ title: fileId ? "File link copied" : "Folder link copied" });
    } catch (error: unknown) {
      toast({ title: "Could not copy link", description: getErrorMessage(error, "Clipboard access is unavailable."), variant: "destructive" });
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
      const [reviewResponse, fileResponse] = await Promise.all([
        api.listProjectFolderReviews(projectId, targetFolderId),
        api.listProjectFiles(projectId, targetFolderId),
      ]);
      setReviews(reviewResponse.data.reviews);
      setReviewTargetFiles(fileResponse.data.files);
      return true;
    } catch (error: unknown) {
      setReviews([]);
      setReviewTargetFiles([]);
      toast({ title: "Could not load folder reviews", description: getErrorMessage(error, "Please try again."), variant: "destructive" });
      return false;
    }
  };

  const openRequestReview = async (target: ReviewTarget) => {
    const eligible = await loadReviewers();
    if (!eligible) return;
    if (!eligible.length) {
      toast({ title: "No eligible reviewers", description: "Add an authorized project reviewer before requesting a review.", variant: "destructive" });
      return;
    }
    setReviewTarget(target);
    setRequestReviewerIds([]);
    setRequestMessage("");
    setRequestReviewOpen(true);
  };

  const openReviewHistory = async (target: ReviewTarget) => {
    setReviewTarget(target);
    if (await loadReviews(target.folderId)) setReviewsOpen(true);
  };

  const submitReviewRequest = async () => {
    if (!reviewTarget || !requestReviewerIds.length) return;
    setReviewBusy(true);
    try {
      await api.requestProjectFolderReview(projectId, reviewTarget.folderId, {
        reviewerIds: requestReviewerIds,
        message: requestMessage.trim() || undefined,
        fileId: reviewTarget.fileId,
      });
      setRequestReviewOpen(false);
      await loadReviews(reviewTarget.folderId);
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
        fileId: review.fileId || reviewFileTargets[review.id] || undefined,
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

  const openTaskDialog = async (target: ReviewTarget) => {
    const eligible = await loadReviewers();
    if (!eligible) return;
    if (!eligible.length) {
      toast({ title: "No eligible reviewers", description: "Add an authorized reviewer before creating a review task.", variant: "destructive" });
      return;
    }
    setTaskTarget(target);
    setTaskTitle(`Review ${target.folderName}`);
    setTaskReviewerId("");
    setTaskDeadline("");
    setTaskDialogOpen(true);
  };

  const createReviewTask = async () => {
    if (!taskTarget || !taskTitle.trim() || !taskReviewerId) return;
    setReviewBusy(true);
    try {
      await api.createProjectTask(projectId, {
        title: taskTitle.trim(),
        description: `Review the project folder and leave feedback.\n\nFolder link: ${folderPath(taskTarget.folderId)}`,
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
  const currentTarget = listing ? { folderId: listing.folder.id, folderName: listing.folder.name } : null;
  const imageFiles = (listing?.files || []).filter(isImageFile);
  const filteredReviews = reviews.filter((review) => reviewTarget?.fileId
    ? review.fileId === reviewTarget.fileId
    : true);

  const handleReviewActionFromPreview = (file: FolderFile, action: "request" | "history") => {
    setImagePreviewFileId(null);
    setPreview(null);
    const target = { folderId: file.folderId, folderName: listing?.folder.name || "Project folder", fileId: file.id, fileName: file.fileName };
    if (action === "request") void openRequestReview(target);
    else void openReviewHistory(target);
  };

  const closeFileViewer = () => {
    previewRequestSequence.current += 1;
    setPreview(null);
    setPreviewSourceFileId(null);
  };

  const openReviewFromFileViewer = (action: "request" | "history") => {
    const file = listing?.files.find((item) => item.id === previewSourceFileId);
    closeFileViewer();
    if (!file || !listing) return;
    const target = { folderId: file.folderId, folderName: listing.folder.name, fileId: file.id, fileName: file.fileName };
    if (action === "request") void openRequestReview(target);
    else void openReviewHistory(target);
  };

  return (
    <section className="min-w-0 space-y-3" aria-label="Project files">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">Project Files</h3>
          <p className="text-xs text-muted-foreground">Private files and folders for this project.</p>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          {listing && currentTarget && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" size="icon" variant="outline" className="h-8 w-8" aria-label={`Folder actions for ${listing.folder.name}`}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => void copyLink(currentTarget.folderId)}><Copy className="mr-2 h-4 w-4" />Copy folder link</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void openRequestReview(currentTarget)}><MessageSquare className="mr-2 h-4 w-4" />Request review</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void openReviewHistory(currentTarget)}><ClipboardCheck className="mr-2 h-4 w-4" />View reviews</DropdownMenuItem>
                {canCreateReviewTask && <DropdownMenuItem onSelect={() => void openTaskDialog(currentTarget)}><Plus className="mr-2 h-4 w-4" />Create review task</DropdownMenuItem>}
                {listing.permissions.canManage && listing.folder.id !== listing.rootFolder.id && <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => openEdit({ type: "folder", action: "rename", id: listing.folder.id, name: listing.folder.name, folderId: listing.folder.parentId || listing.rootFolder.id })}><Pencil className="mr-2 h-4 w-4" />Rename folder</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => openEdit({ type: "folder", action: "move", id: listing.folder.id, name: listing.folder.name, folderId: listing.folder.parentId || listing.rootFolder.id })}><ArrowLeft className="mr-2 h-4 w-4 rotate-180" />Move folder</DropdownMenuItem>
                  <DropdownMenuItem className="text-destructive-text focus:text-destructive-text" onSelect={() => void removeFolder({
                    ...listing.folder,
                    scope: "workspace",
                    companyId: workspaceId,
                    projectId,
                    ownerUserId: null,
                    description: null,
                    createdAt: "",
                    updatedAt: "",
                  })}><Trash2 className="mr-2 h-4 w-4" />Delete folder</DropdownMenuItem>
                </>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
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
            <div className="space-y-3">
              {listing.folder.id !== listing.rootFolder.id && (
                <button type="button" className="flex w-full items-center gap-2 rounded-md border px-3 py-2.5 text-left text-sm hover:bg-muted/40" onClick={() => navigateToFolder(listing.breadcrumbs.at(-2)?.id || listing.rootFolder.id)}>
                  <ArrowLeft className="h-4 w-4 text-muted-foreground" />Parent folder
                </button>
              )}
              {listing.folders.length > 0 && (
                <div className="divide-y rounded-lg border" aria-label="Folders">
                  {listing.folders.map((folder) => {
                    const target = { folderId: folder.id, folderName: folder.name };
                    const editTargetForFolder = (action: "rename" | "move"): EditTarget => ({ type: "folder", action, id: folder.id, name: folder.name, folderId: folder.parentId || listing.rootFolder.id });
                    return (
                      <div key={folder.id} className="flex min-w-0 items-center gap-2 px-2.5 py-2">
                        <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm hover:text-primary-text" onClick={() => navigateToFolder(folder.id)}>
                          <Folder className="h-4 w-4 shrink-0 text-primary-text" /><span className="truncate">{folder.name}</span>
                        </button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={`Actions for folder ${folder.name}`}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => navigateToFolder(folder.id)}><Folder className="mr-2 h-4 w-4" />Open folder</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => void copyLink(folder.id)}><Copy className="mr-2 h-4 w-4" />Copy folder link</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => void openRequestReview(target)}><MessageSquare className="mr-2 h-4 w-4" />Request review</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => void openReviewHistory(target)}><ClipboardCheck className="mr-2 h-4 w-4" />View reviews</DropdownMenuItem>
                            {canCreateReviewTask && <DropdownMenuItem onSelect={() => void openTaskDialog(target)}><Plus className="mr-2 h-4 w-4" />Create review task</DropdownMenuItem>}
                            {listing.permissions.canManage && <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onSelect={() => openEdit(editTargetForFolder("rename"))}><Pencil className="mr-2 h-4 w-4" />Rename</DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => openEdit(editTargetForFolder("move"))}><ArrowLeft className="mr-2 h-4 w-4 rotate-180" />Move</DropdownMenuItem>
                              <DropdownMenuItem className="text-destructive-text focus:text-destructive-text" onSelect={() => void removeFolder(folder)} disabled={busy}><Trash2 className="mr-2 h-4 w-4" />Delete</DropdownMenuItem>
                            </>}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    );
                  })}
                </div>
              )}

              {imageFiles.length > 0 && (
                <div className="grid min-w-0 grid-cols-2 gap-3" aria-label="Image gallery">
                  {imageFiles.map((file) => (
                    <div key={file.id} className="group min-w-0 overflow-hidden rounded-lg border bg-card">
                      <ProjectImageThumbnail file={file} onOpen={() => void openFilePreview(file)} />
                      <div className="flex min-w-0 items-center gap-1.5 px-2 py-1.5">
                        <p className="min-w-0 flex-1 truncate text-xs font-medium" title={file.fileName}>{file.fileName}</p>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><Button type="button" size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label={`Actions for file ${file.fileName}`}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => void openFilePreview(file)}><Eye className="mr-2 h-4 w-4" />Preview</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => void downloadFile(file)}><Download className="mr-2 h-4 w-4" />Download</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => void copyLink(file.folderId, file.id)}><Link2 className="mr-2 h-4 w-4" />Copy file link</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => void openRequestReview({ folderId: file.folderId, folderName: listing.folder.name, fileId: file.id, fileName: file.fileName })}><MessageSquare className="mr-2 h-4 w-4" />Request review</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => void openReviewHistory({ folderId: file.folderId, folderName: listing.folder.name, fileId: file.id, fileName: file.fileName })}><ClipboardCheck className="mr-2 h-4 w-4" />View reviews</DropdownMenuItem>
                            {canEditFile(file) && <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onSelect={() => openEdit({ type: "file", action: "rename", id: file.id, name: file.fileName, folderId: file.folderId })}><Pencil className="mr-2 h-4 w-4" />Rename</DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => openEdit({ type: "file", action: "move", id: file.id, name: file.fileName, folderId: file.folderId })} disabled={listing.folderOptions.length < 2}><ArrowLeft className="mr-2 h-4 w-4 rotate-180" />Move</DropdownMenuItem>
                              <DropdownMenuItem className="text-destructive-text focus:text-destructive-text" onSelect={() => void removeFile(file)} disabled={busy}><Trash2 className="mr-2 h-4 w-4" />Delete</DropdownMenuItem>
                            </>}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {listing.files.filter((file) => !isImageFile(file)).length > 0 && (
                <div className="divide-y rounded-lg border" aria-label="Other project files">
                  {listing.files.filter((file) => !isImageFile(file)).map((file) => {
                    const Icon = getFileIcon(file.fileType, file.fileName);
                    return (
                      <div key={file.id} className="flex min-w-0 items-center gap-2 px-2.5 py-2">
                        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => void openFilePreview(file)} aria-label={`Preview ${file.fileName}`}>
                          <span className="block truncate text-sm">{file.fileName}</span>
                          <span className="block truncate text-[0.6875rem] text-muted-foreground">{file.fileType || "File"} · {formatTaskDeadline(file.createdAt)}</span>
                        </button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={`Actions for file ${file.fileName}`}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => void openFilePreview(file)}><Eye className="mr-2 h-4 w-4" />Preview</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => void downloadFile(file)}><Download className="mr-2 h-4 w-4" />Download</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => void copyLink(file.folderId, file.id)}><Link2 className="mr-2 h-4 w-4" />Copy file link</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => void openRequestReview({ folderId: file.folderId, folderName: listing.folder.name, fileId: file.id, fileName: file.fileName })}><MessageSquare className="mr-2 h-4 w-4" />Request review</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => void openReviewHistory({ folderId: file.folderId, folderName: listing.folder.name, fileId: file.id, fileName: file.fileName })}><ClipboardCheck className="mr-2 h-4 w-4" />View reviews</DropdownMenuItem>
                            {canEditFile(file) && <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onSelect={() => openEdit({ type: "file", action: "rename", id: file.id, name: file.fileName, folderId: file.folderId })}><Pencil className="mr-2 h-4 w-4" />Rename</DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => openEdit({ type: "file", action: "move", id: file.id, name: file.fileName, folderId: file.folderId })} disabled={listing.folderOptions.length < 2}><ArrowLeft className="mr-2 h-4 w-4 rotate-180" />Move</DropdownMenuItem>
                              <DropdownMenuItem className="text-destructive-text focus:text-destructive-text" onSelect={() => void removeFile(file)} disabled={busy}><Trash2 className="mr-2 h-4 w-4" />Delete</DropdownMenuItem>
                            </>}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    );
                  })}
                </div>
              )}

              {!listing.folders.length && !listing.files.length && <p className="rounded-lg border border-dashed px-3 py-8 text-center text-sm text-muted-foreground">This folder is empty.</p>}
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
            <DialogTitle>Request {reviewTarget?.fileId ? "file" : "folder"} review</DialogTitle>
            <DialogDescription>
              Choose authorized project reviewers for “{reviewTarget?.fileName || reviewTarget?.folderName}”. They will receive a notification linking to this exact {reviewTarget?.fileId ? "file" : "folder"}.
            </DialogDescription>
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
            <DialogTitle>{reviewTarget?.fileId ? "File reviews" : "Folder reviews"}</DialogTitle>
            <DialogDescription>Review comments and decisions for “{reviewTarget?.fileName || reviewTarget?.folderName}”.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {filteredReviews.length ? filteredReviews.map((review) => {
              const isRequester = String(review.requesterId) === String(user?.id);
              const isAssignedReviewer = review.reviewerIds.some((reviewerId) => String(reviewerId) === String(user?.id));
              const statusLabel = review.status === "approved" ? "Approved" : review.status === "changes_requested" ? "Changes requested" : "Pending review";
              return <article key={review.id} className="space-y-3 rounded-lg border p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{statusLabel}</p>
                    <p className="text-xs text-muted-foreground">Requested by {review.requester?.name || "Project member"} · {review.reviewers.map((reviewer) => reviewer.name).join(", ")}</p>
                    {review.fileId && <p className="mt-1 text-xs text-muted-foreground">File: {reviewTargetFiles.find((file) => file.id === review.fileId)?.fileName || "Project file"}</p>}
                  </div>
                  <span className="rounded-full bg-muted px-2 py-1 text-[0.6875rem]">{statusLabel}</span>
                </div>
                <ol className="space-y-2 border-l pl-3">
                  {review.history.map((event, index) => {
                    const eventLabel = event.action === "requested" ? "Review requested" : event.action === "changes_requested" ? "Changes requested" : event.action === "resubmitted" ? "Review resubmitted" : event.action === "approved" ? "Review approved" : "Comment";
                    const fileName = event.fileId ? reviewTargetFiles.find((file) => file.id === event.fileId)?.fileName : null;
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
                    {review.fileId ? (
                      <p className="text-xs text-muted-foreground">Comments are attached to {reviewTarget?.fileName || "the reviewed file"}.</p>
                    ) : (
                      <Select value={reviewFileTargets[review.id] || "folder"} onValueChange={(value) => setReviewFileTargets((current) => ({ ...current, [review.id]: value === "folder" ? "" : value }))}>
                        <SelectTrigger aria-label="Comment location"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="folder">Folder comment</SelectItem>
                          {reviewTargetFiles.map((file) => <SelectItem key={file.id} value={file.id}>{file.fileName}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    )}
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
            }) : <p className="py-6 text-center text-sm text-muted-foreground">No reviews have been requested for this {reviewTarget?.fileId ? "file" : "folder"}.</p>}
          </div>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setReviewsOpen(false)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={taskDialogOpen} onOpenChange={setTaskDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Create folder review task</DialogTitle><DialogDescription>The task will be created in this project and include a secure link to “{taskTarget?.folderName}”.</DialogDescription></DialogHeader>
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

      <Dialog open={previewLoading || !!previewError} onOpenChange={(open) => {
        if (!open) {
          setPreviewLoading(false);
          setPreviewError(null);
          setPreviewErrorFile(null);
          setPreviewSourceFileId(null);
          previewRequestSequence.current += 1;
        }
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{previewLoading ? "Loading file preview" : "Preview unavailable"}</DialogTitle></DialogHeader>
          {previewLoading ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading through secure project file access…</p>
            : <div role="alert"><p className="text-sm text-muted-foreground">{previewError}</p><p className="mt-1 text-sm font-medium">{previewErrorFile?.fileName}</p></div>}
          <DialogFooter>
            {!previewLoading && previewErrorFile && <Button type="button" variant="outline" onClick={() => void openFilePreview(previewErrorFile)}>Try again</Button>}
            <Button type="button" variant="outline" onClick={() => { setPreviewLoading(false); setPreviewError(null); setPreviewErrorFile(null); }}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ProjectImagePreviewDialog
        open={!!imagePreviewFileId}
        files={imageFiles}
        initialFileId={imagePreviewFileId}
        onClose={() => setImagePreviewFileId(null)}
        onRequestReview={(file) => handleReviewActionFromPreview(file, "request")}
        onViewReviews={(file) => handleReviewActionFromPreview(file, "history")}
      />
      <FileViewer
        file={preview}
        onClose={closeFileViewer}
        onRequestReview={() => openReviewFromFileViewer("request")}
        onViewReviews={() => openReviewFromFileViewer("history")}
      />
    </section>
  );
}
