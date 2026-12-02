import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listProjectFiles: vi.fn(),
  listProjectFolderReviewers: vi.fn(),
  listProjectFolderReviews: vi.fn(),
  requestProjectFolderReview: vi.fn(),
  addProjectFolderReviewComment: vi.fn(),
  updateProjectFolderReview: vi.fn(),
  createProjectTask: vi.fn(),
  createProjectFolder: vi.fn(),
  uploadProjectFiles: vi.fn(),
  updateProjectFolder: vi.fn(),
  updateProjectFile: vi.fn(),
  deleteProjectFile: vi.fn(),
  deleteProjectFolder: vi.fn(),
  downloadDriveFile: vi.fn(),
  triggerBlobDownload: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  api: {
    listProjectFiles: mocks.listProjectFiles,
    listProjectFolderReviewers: mocks.listProjectFolderReviewers,
    listProjectFolderReviews: mocks.listProjectFolderReviews,
    requestProjectFolderReview: mocks.requestProjectFolderReview,
    addProjectFolderReviewComment: mocks.addProjectFolderReviewComment,
    updateProjectFolderReview: mocks.updateProjectFolderReview,
    createProjectTask: mocks.createProjectTask,
    createProjectFolder: mocks.createProjectFolder,
    uploadProjectFiles: mocks.uploadProjectFiles,
    updateProjectFolder: mocks.updateProjectFolder,
    updateProjectFile: mocks.updateProjectFile,
    deleteProjectFile: mocks.deleteProjectFile,
    deleteProjectFolder: mocks.deleteProjectFolder,
    downloadDriveFile: mocks.downloadDriveFile,
  },
  triggerBlobDownload: mocks.triggerBlobDownload,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "member-1" }, workspaceRole: "member" }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/components/connectedStorage/ConnectedStorageAttachmentsSection", () => ({
  ConnectedStorageAttachmentsSection: ({ enabled }: { enabled: boolean }) => <div data-testid="dropbox-source" data-enabled={String(enabled)} />,
}));
vi.mock("@/pages/GoogleDrivePage", () => ({
  default: ({ compact }: { compact: boolean }) => <div data-testid="google-drive-source" data-compact={String(compact)} />,
}));

import ProjectFilesManager from "@/components/projects/ProjectFilesManager";
import ProjectFileSourceTabs from "@/components/projects/ProjectFileSourceTabs";
import ProjectBadge from "@/components/projects/ProjectBadge";
import TaskDescriptionText from "@/components/tasks/TaskDescriptionText";
import { getNotificationLink } from "@/lib/notificationLink";

const listing = {
  rootFolder: { id: "root", name: "Project Files" },
  folder: { id: "root", name: "Project Files", parentId: null },
  breadcrumbs: [{ id: "root", name: "Project Files" }],
  folders: [{ id: "folder-1", scope: "workspace" as const, projectId: "project-1", name: "Contracts", parentId: "root", createdAt: "", updatedAt: "" }],
  folderOptions: [
    { id: "root", name: "Project Files", parentId: null },
    { id: "folder-1", name: "Contracts", parentId: "root" },
  ],
  files: [{ id: "file-1", folderId: "root", fileName: "brief.pdf", fileType: "application/pdf", fileSize: 10, uploadedBy: "member-1", createdAt: "2026-11-20T12:00:00Z", updatedAt: "" }],
  permissions: { canUpload: false, canManage: false },
};

describe("Project Files UI", () => {
  beforeEach(() => {
    Object.values(mocks).forEach((mock) => mock.mockReset());
    let objectUrlIndex = 0;
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => `blob:project-test-${++objectUrlIndex}`) });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    mocks.listProjectFolderReviewers.mockResolvedValue({ data: { reviewers: [] } });
    mocks.listProjectFolderReviews.mockResolvedValue({ data: { reviews: [] } });
    mocks.downloadDriveFile.mockResolvedValue({ blob: new Blob(["file"], { type: "image/png" }), fileName: "image.png", contentType: "image/png" });
    mocks.listProjectFiles.mockImplementation(async (_projectId: string, folderId?: string) => ({
      data: folderId && folderId !== "root"
        ? { ...listing, folder: { id: folderId, name: "Contracts", parentId: "root" }, breadcrumbs: listing.breadcrumbs.concat({ id: folderId, name: "Contracts" }), folders: [], files: [{ ...listing.files[0], id: "file-2", folderId, fileName: "approved-design.pdf" }] }
        : listing,
    }));
  });

  it("uses the project-scoped file API and does not show mutations to read-only members", async () => {
    render(<MemoryRouter><ProjectFilesManager projectId="project-1" workspaceId="workspace-9" /></MemoryRouter>);
    expect(await screen.findByText("brief.pdf")).toBeInTheDocument();
    expect(mocks.listProjectFiles).toHaveBeenCalledWith("project-1", undefined);
    expect(screen.queryByRole("button", { name: "Upload" })).toBeNull();
    expect(screen.queryByRole("button", { name: "New folder" })).toBeNull();

    mocks.downloadDriveFile.mockResolvedValue({ blob: new Blob(["pdf"]), fileName: "brief.pdf", contentType: "application/pdf" });
    await userEvent.click(screen.getByRole("button", { name: "Actions for file brief.pdf" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Download" }));
    await waitFor(() => expect(mocks.downloadDriveFile).toHaveBeenCalledWith("file-1"));
    expect(mocks.triggerBlobDownload).toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Contracts" }));
    await waitFor(() => expect(mocks.listProjectFiles).toHaveBeenLastCalledWith("project-1", "folder-1"));
  });

  it("loads the folder from a direct link and preserves it in the route for refreshes", async () => {
    function LocationProbe() {
      const location = useLocation();
      return <output aria-label="Current search">{location.search}</output>;
    }

    render(
      <MemoryRouter initialEntries={["/projects/project-1?workspace=workspace-9&folder=folder-1"]}>
        <ProjectFilesManager projectId="project-1" workspaceId="workspace-9" />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(await screen.findByText("approved-design.pdf")).toBeInTheDocument();
    expect(mocks.listProjectFiles).toHaveBeenCalledWith("project-1", "folder-1");
    expect(screen.getByLabelText("Current search")).toHaveTextContent("folder=folder-1");
  });

  it("opens the exact selected file from a file deep link after the folder contents load", async () => {
    const linkedImage = { ...listing.files[0], fileName: "brief.png", fileType: "image/png" };
    mocks.listProjectFiles.mockResolvedValue({ data: { ...listing, files: [linkedImage] } });
    mocks.downloadDriveFile.mockResolvedValue({
      blob: new Blob(["image"], { type: "image/png" }),
      fileName: "brief.png",
      contentType: "image/png",
    });
    render(
      <MemoryRouter initialEntries={["/projects/project-1?workspace=workspace-9&folder=root&file=file-1"]}>
        <ProjectFilesManager projectId="project-1" workspaceId="workspace-9" />
      </MemoryRouter>,
    );

    await waitFor(() => expect(mocks.downloadDriveFile).toHaveBeenCalledWith("file-1"));
    const previewDialog = await screen.findByRole("dialog");
    expect(within(previewDialog).getByRole("heading", { name: "brief.png" })).toBeInTheDocument();
    expect(within(previewDialog).getByRole("button", { name: "Request review" })).toBeInTheDocument();
  });

  it("copies a stable workspace/project/folder URL without exposing file storage URLs", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    render(<MemoryRouter><ProjectFilesManager projectId="project-1" workspaceId="workspace-9" /></MemoryRouter>);

    await screen.findByText("brief.pdf");
    await userEvent.click(screen.getByRole("button", { name: "Folder actions for Project Files" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Copy folder link" }));

    expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\/projects\/project-1\?workspace=workspace-9&folder=root$/));
    expect(writeText.mock.calls[0][0]).not.toContain("cloudinary");
  });

  it("requests a review from a selected eligible reviewer", async () => {
    mocks.listProjectFolderReviewers.mockResolvedValue({
      data: { reviewers: [{ userId: "reviewer-1", firstName: "Riley", lastName: "Reviewer", email: "riley@example.test", workspaceRole: "admin", projectRole: null }] },
    });
    mocks.requestProjectFolderReview.mockResolvedValue({ data: { review: {} } });
    render(<MemoryRouter><ProjectFilesManager projectId="project-1" workspaceId="workspace-9" /></MemoryRouter>);

    await screen.findByText("brief.pdf");
    await userEvent.click(screen.getByRole("button", { name: "Folder actions for Project Files" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Request review" }));
    await userEvent.click(await screen.findByRole("button", { name: /Riley Reviewer/ }));
    await userEvent.type(screen.getByPlaceholderText("Optional message for the reviewers"), "Please check the design.");
    await userEvent.click(screen.getByRole("button", { name: "Send request" }));

    await waitFor(() => expect(mocks.requestProjectFolderReview).toHaveBeenCalledWith("project-1", "root", {
      reviewerIds: ["reviewer-1"],
      message: "Please check the design.",
    }));
  });

  it("requests a review for the selected file rather than its containing folder", async () => {
    mocks.listProjectFolderReviewers.mockResolvedValue({
      data: { reviewers: [{ userId: "reviewer-1", firstName: "Riley", lastName: "Reviewer", email: "riley@example.test", workspaceRole: "admin", projectRole: null }] },
    });
    mocks.requestProjectFolderReview.mockResolvedValue({ data: { review: {} } });
    render(<MemoryRouter><ProjectFilesManager projectId="project-1" workspaceId="workspace-9" /></MemoryRouter>);

    await screen.findByText("brief.pdf");
    await userEvent.click(screen.getByRole("button", { name: "Actions for file brief.pdf" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Request review" }));
    expect(await screen.findByText(/Request file review/)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: /Riley Reviewer/ }));
    await userEvent.click(screen.getByRole("button", { name: "Send request" }));

    await waitFor(() => expect(mocks.requestProjectFolderReview).toHaveBeenCalledWith("project-1", "root", {
      reviewerIds: ["reviewer-1"],
      message: undefined,
      fileId: "file-1",
    }));
  });

  it("previews images with keyboard and button navigation and closes on Escape", async () => {
    const images = [
      { ...listing.files[0], id: "image-1", fileName: "design-one.png", fileType: "image/png" },
      { ...listing.files[0], id: "image-2", fileName: "design-two.png", fileType: "image/png" },
    ];
    mocks.listProjectFiles.mockResolvedValue({ data: { ...listing, files: images } });
    render(<MemoryRouter><ProjectFilesManager projectId="project-1" workspaceId="workspace-9" /></MemoryRouter>);

    await userEvent.click(await screen.findByRole("button", { name: "Preview design-one.png" }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(mocks.downloadDriveFile).toHaveBeenCalledWith("image-1"));

    await userEvent.click(within(dialog).getByRole("button", { name: "Next image" }));
    await waitFor(() => expect(mocks.downloadDriveFile).toHaveBeenCalledWith("image-2"));
    expect(within(await screen.findByRole("dialog")).getByRole("img", { name: "design-two.png" })).toBeInTheDocument();

    await userEvent.keyboard("{ArrowLeft}");
    await waitFor(() => expect(within(screen.getByRole("dialog")).getByRole("img", { name: "design-one.png" })).toBeInTheDocument());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("loads provider tabs lazily and keeps project files context while switching sources", async () => {
    function LocationProbe() {
      const location = useLocation();
      return <output aria-label="Current search">{location.search}</output>;
    }

    render(
      <MemoryRouter>
        <ProjectFileSourceTabs
          projectId="project-1"
          workspaceId="workspace-9"
          canCreateReviewTask={false}
          onTaskCreated={() => undefined}
          canAttachDropbox
        />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(await screen.findByText("brief.pdf")).toBeInTheDocument();
    expect(screen.queryByTestId("dropbox-source")).toBeNull();
    expect(screen.queryByTestId("google-drive-source")).toBeNull();

    await userEvent.click(screen.getByRole("tab", { name: "Dropbox" }));
    expect(await screen.findByTestId("dropbox-source")).toHaveAttribute("data-enabled", "true");
    await userEvent.click(screen.getByRole("tab", { name: "Google Drive" }));
    expect(await screen.findByTestId("google-drive-source")).toHaveAttribute("data-compact", "true");
    expect(screen.getByLabelText("Current search")).toHaveTextContent("fileSource=google-drive");
    expect(mocks.listProjectFiles).toHaveBeenCalledTimes(1);
  });

  it("renders a project folder task path as a clickable internal link", () => {
    render(<TaskDescriptionText description="Review this folder.\n\nFolder link: /projects/123e4567-e89b-12d3-a456-426614174000?workspace=123e4567-e89b-12d3-a456-426614174001&folder=123e4567-e89b-12d3-a456-426614174002" />);
    expect(screen.getByRole("link", { name: "Open project folder" })).toHaveAttribute(
      "href",
      "/projects/123e4567-e89b-12d3-a456-426614174000?workspace=123e4567-e89b-12d3-a456-426614174001&folder=123e4567-e89b-12d3-a456-426614174002",
    );
  });

  it("opens project review notifications at the exact workspace folder", () => {
    expect(getNotificationLink({
      id: "notification-1",
      userId: "reviewer-1",
      companyId: "workspace-9",
      type: "project_folder_review_requested",
      title: "Review requested",
      message: "",
      data: { action: "project_folder_review", projectId: "project-1", folderId: "folder-1" },
      isRead: false,
      createdAt: "",
      updatedAt: "",
    })).toBe("/projects/project-1?workspace=workspace-9&folder=folder-1");
  });

  it("opens file review notifications at the exact workspace folder and file", () => {
    expect(getNotificationLink({
      id: "notification-2",
      userId: "reviewer-1",
      companyId: "workspace-9",
      type: "project_folder_review_requested",
      title: "Review requested",
      message: "",
      data: { action: "project_folder_review", projectId: "project-1", folderId: "folder-1", fileId: "file-7" },
      isRead: false,
      createdAt: "",
      updatedAt: "",
    })).toBe("/projects/project-1?workspace=workspace-9&folder=folder-1&file=file-7");
  });

  it("renders a parent project badge as a separate project link", () => {
    render(<MemoryRouter><ProjectBadge project={{ id: "project-1", companyId: "workspace-9", name: "Launch" }} /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Open project Launch" })).toHaveAttribute("href", "/projects/project-1?workspace=workspace-9");
    const { container } = render(<MemoryRouter><ProjectBadge project={null} /></MemoryRouter>);
    expect(container.querySelector("a")).toBeNull();
  });
});
