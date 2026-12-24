import { taxWords } from "@rastrata/ui";
import { type Accessor, createEffect, createSignal, onCleanup } from "solid-js";
import type { TaxToolbar } from "./controller";
import { saveCsv } from "./download";
import { failureText } from "./failure";

/** The CSV downloads of one tax tool, as the Export menu offers them: which one is being made, and what the
 * last one said (the file it saved, or why it could not be made, never swallowed). */
export function createCsvExports<F extends string>(
  make: (file: F) => Promise<{ filename: string; mediaType: string; content: string }> | undefined,
) {
  const [exporting, setExporting] = createSignal<F | null>(null);
  const [message, setMessage] = createSignal("");
  async function download(file: F) {
    const pending = make(file);
    if (!pending) return;
    setExporting(() => file);
    setMessage("");
    try {
      const done = await pending;
      setMessage(taxWords.exported(saveCsv(done.filename, done.mediaType, done.content)));
    } catch (cause) {
      setMessage(failureText(cause, taxWords.exportFailed));
    } finally {
      setExporting(null);
    }
  }
  return { exporting, message, setMessage, download };
}

/** Put a tool's downloads in the row of choices while the tool is on screen, and take them out when it
 * goes. */
export function provideToolbar(
  onToolbar: ((toolbar: TaxToolbar | null) => void) | undefined,
  toolbar: Accessor<TaxToolbar | null>,
) {
  if (!onToolbar) return;
  createEffect(() => onToolbar(toolbar()));
  onCleanup(() => onToolbar(null));
}
