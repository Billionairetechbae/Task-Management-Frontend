import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import type { ConnectedStorageAttachment } from "@/lib/api";
import { ConnectedStorageAttachmentsSection } from "@/components/connectedStorage/ConnectedStorageAttachmentsSection";
import GoogleDrivePage from "@/pages/GoogleDrivePage";
import ProjectFilesManager from "@/components/projects/ProjectFilesManager";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type FileSource = "project" | "dropbox" | "google-drive";
const INTERNAL_ROLES = ["owner", "admin", "manager", "member"];

function getFileSource(value: string | null): FileSource {
  return value === "dropbox" || value === "google-drive" ? value : "project";
}

interface ProjectFileSourceTabsProps {
  projectId: string;
  workspaceId: string;
  canCreateReviewTask: boolean;
  onTaskCreated: () => void;
  canAttachDropbox: boolean;
  initialDropboxAttachments?: ConnectedStorageAttachment[];
}

export default function ProjectFileSourceTabs({
  projectId,
  workspaceId,
  canCreateReviewTask,
  onTaskCreated,
  canAttachDropbox,
  initialDropboxAttachments,
}: ProjectFileSourceTabsProps) {
  const { workspaceRole } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeSource = getFileSource(searchParams.get("fileSource"));
  const [visitedSources, setVisitedSources] = useState<Set<FileSource>>(() => new Set([activeSource]));
  const internal = INTERNAL_ROLES.includes(String(workspaceRole));

  const selectSource = (value: string) => {
    const nextSource = getFileSource(value);
    setVisitedSources((visited) => new Set(visited).add(nextSource));
    const nextParams = new URLSearchParams(searchParams);
    if (nextSource === "project") nextParams.delete("fileSource");
    else nextParams.set("fileSource", nextSource);
    setSearchParams(nextParams, { replace: true });
  };

  return (
    <Tabs value={activeSource} onValueChange={selectSource} className="min-w-0">
      <TabsList className="grid h-auto w-full grid-cols-3 gap-1">
        <TabsTrigger value="project" className="min-w-0 px-2 py-2 text-xs sm:text-sm">Project Files</TabsTrigger>
        <TabsTrigger value="dropbox" className="min-w-0 px-2 py-2 text-xs sm:text-sm">Dropbox</TabsTrigger>
        <TabsTrigger value="google-drive" className="min-w-0 px-2 py-2 text-xs sm:text-sm">Google Drive</TabsTrigger>
      </TabsList>

      <TabsContent value="project" forceMount className="min-w-0 data-[state=inactive]:hidden">
        {visitedSources.has("project") && (
          <ProjectFilesManager
            projectId={projectId}
            workspaceId={workspaceId}
            canCreateReviewTask={canCreateReviewTask}
            onTaskCreated={onTaskCreated}
          />
        )}
      </TabsContent>

      <TabsContent value="dropbox" forceMount className="min-w-0 data-[state=inactive]:hidden">
        {visitedSources.has("dropbox") && (internal ? (
          <ConnectedStorageAttachmentsSection
            targetType="project"
            targetId={projectId}
            canAttach={canAttachDropbox}
            initialAttachments={initialDropboxAttachments}
            title="Dropbox files"
            enabled={activeSource === "dropbox"}
            showEmptyState
          />
        ) : (
          <p role="status" className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            Dropbox project files are unavailable to this account.
          </p>
        ))}
      </TabsContent>

      <TabsContent value="google-drive" forceMount className="min-w-0 data-[state=inactive]:hidden">
        {visitedSources.has("google-drive") && <GoogleDrivePage embedded compact />}
      </TabsContent>
    </Tabs>
  );
}
