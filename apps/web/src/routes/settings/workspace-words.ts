/** The words of the two blocks about the workspace itself, at the foot of Business (workspace.tsx): Export
 * your books, and the danger zone. */
export const workspaceWords = {
  failed: "We could not load your business",
  retry: "Try again",
  exportEyebrow: "Export",
  exportBody: "Everything in your books as one file you can keep and open without Rastrata.",
  exportAction: "Export your books",
  exportMaking: "Making the export…",
  exportReading: "Reading the books…",
  exportFetching: "Fetching the file…",
  exportStage: (stage: string, percent: number | null) =>
    percent === null ? `${stage}…` : `${stage}… ${percent}%`,
  exportDone: (name: string) => `Your books were exported. The file ${name} is in your downloads.`,
  exportAgain: "Export again",
  dangerEyebrow: "Danger zone",
  deleteTitle: "Delete this business",
  deleteDialogTitle: "Delete this business?",
  deleteBody:
    "For thirty days you can bring it back from the list of your businesses; after that it is erased.",
  deleteOpen: "Delete business",
  deleteLabel: (name: string) => `Type "${name}" to confirm`,
  deleteAction: "Delete this business",
  deleteCancel: "Cancel",
  deleting: "Deleting…",
};
