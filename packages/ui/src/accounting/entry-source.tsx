import { Show, type JSX } from "solid-js";
import { Button } from "../button";
import { Details, DetailsList } from "../kit/details";
import { entryWords } from "./entry-words";
import { isOpaqueProviderReference } from "./evidence-display";

export interface EntrySourceProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The stable ID of the event the entry records (kept off screen; never shown as raw API data). */
  sourceId: string;
  /** What the event was, in the source's own words. */
  description: string;
  /** Where the evidence of it is, when the source said. */
  evidence: string;
  /** The record is being read. */
  busy?: boolean | undefined;
  /** Read the source's record: what the ledger holds for it, and the entries linked to it. Left out
   * when the record is already shown. */
  onInspect?: (() => void) | undefined;
  /** The record, once read. */
  children?: JSX.Element;
}

/** "Where this entry came from": human-readable description and linked entries for a draft tied to a
 * source event. Raw source IDs and internal operation identifiers stay in the API and CLI. */
export function EntrySource(props: EntrySourceProps): JSX.Element {
  const w = entryWords.source;
  const items = () => [
    ...(props.description.trim() === ""
      ? []
      : [{ label: w.description, value: props.description }]),
    ...(isOpaqueProviderReference(props.evidence)
      ? []
      : [{ label: w.evidence, value: props.evidence.trim() }]),
  ];
  return (
    <div class="rt-entry-source-fold">
      <Details summary={w.summary} open={props.open} onOpenChange={props.onOpenChange}>
        <Show when={items().length > 0}>
          <DetailsList items={items()} />
        </Show>
        <Show when={props.onInspect}>
          <div class="rt-entry-source-actions">
            <Button
              variant="secondary"
              size="sm"
              label={w.inspect}
              disabled={props.busy === true}
              onClick={() => props.onInspect?.()}
            />
          </div>
        </Show>
        {props.children}
      </Details>
    </div>
  );
}
