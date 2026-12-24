import { useRouter } from "@tanstack/solid-router";
import { onMount } from "solid-js";

/** `/settings/workspace` was a page with the export and the deletion of a workspace. Both are at the foot of
 * Business, so the old address (a bookmark, a link in a message) opens Business. */
export function WorkspaceRedirect() {
  const router = useRouter();
  onMount(() => router.history.replace("/settings"));
  return null;
}
