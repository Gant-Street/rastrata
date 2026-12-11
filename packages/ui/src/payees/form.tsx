import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  type JSX,
  Match,
  on,
  Show,
  Switch,
} from "solid-js";
import { CheckField } from "../accounting-controls";
import { Button } from "../button";
import { enterSubmits } from "../chart/enter-submits";
import { ComboField } from "../combo-field";
import { Dialog } from "../dialog";
import { ErrorSummary, type FormError } from "../error-summary";
import { ToneMarker } from "../kit";
import { Notice } from "../notice";
import { TextArea, TextField } from "../text-field";
import {
  formErrors,
  hasErrors,
  NAME_MAX,
  NOTE_MAX,
  type PayeeFormErrors,
  parseWords,
  payeeNamed,
  testSentences,
  wouldRefuse,
} from "./logic";
import type { PayeeFormValues, PayeeTestData, PayeeView } from "./types";
import { words } from "./words";

/** `error` only when there is one: the fields take it as an optional string, not as undefined. */
const maybeError = (message: string | undefined): { error?: string } =>
  message ? { error: message } : {};

/** What the words typed so far would find, as the service last said it. A check that is under way keeps the
 * last answer in view, marked busy, so the sentences do not flash while a person types. */
function WhatTheyFind(props: {
  typed: boolean;
  test: PayeeTestData | undefined;
  checking: boolean;
  failed: boolean;
}): JSX.Element {
  const id = createUniqueId();
  const sentences = createMemo(() => (props.test ? testSentences(props.test) : []));
  return (
    <section
      class="rt-payees-test"
      aria-labelledby={id}
      aria-live="polite"
      aria-busy={props.checking}
    >
      <h3 id={id}>{words.testTitle}</h3>
      <Switch>
        <Match when={!props.typed}>
          <p class="rt-hint">{words.testIdle}</p>
        </Match>
        <Match when={props.test === undefined && props.failed}>
          <p class="rt-hint">{words.testFailed}</p>
        </Match>
        <Match when={props.test === undefined}>
          <p class="rt-hint">{words.testReading}</p>
        </Match>
        <Match when={props.test !== undefined}>
          <ul class="rt-payees-sentences" data-checking={props.checking ? "" : undefined}>
            <For each={sentences()}>
              {(sentence) => (
                <li>
                  <ToneMarker tone={sentence.tone} />
                  <span>{sentence.text}</span>
                </li>
              )}
            </For>
          </ul>
          <Show when={props.failed}>
            <p class="rt-hint">{words.testFailed}</p>
          </Show>
        </Match>
      </Switch>
    </section>
  );
}

/** Name a payee out of what a bank wrote, or change one: its name, the words that find it, a note and
 * whether it is retired. A side sheet, so the report stays in view behind it. Under the words it says what
 * they would find, before anything is saved: how many transactions, what moves from another payee, what
 * would be tied. A problem is said beside its field and in a summary that moves focus there; a refusal
 * from the service is shown above the form and every answer stays. Closing leaves nothing changed, and
 * saving posts nothing: only which row a transaction is in changes.
 *
 * Naming offers the payees the person already has, as QuickBooks' and Xero's payee fields do: the name is
 * typed or picked from them, and a name they already have is that payee, so the words are added to it (the
 * button says so) rather than refused as a second payee of the same name. A check says nobody's name, so
 * naming the payee of one asks for the name alone. */
export function PayeeDrawer(props: {
  mode: "name" | "edit";
  /** What the bank wrote, when the payee is being named out of it. */
  from?: string | undefined;
  /** The payees the person has, offered under the name when naming one. Without them the name is typed. */
  payees?: readonly PayeeView[] | undefined;
  /** Naming the payee of one check, whose text says nobody's name: the name alone, no words. */
  check?: boolean | undefined;
  initial: PayeeFormValues;
  /** The payee is also a 1099 vendor: its name and words are kept the same there. */
  hasTaxDetails?: boolean | undefined;
  /** What the words typed so far would find, as the service last said it. */
  test: PayeeTestData | undefined;
  /** A check is under way. */
  checking?: boolean | undefined;
  /** The last check could not be made. */
  checkFailed?: boolean | undefined;
  /** The words changed, or the payee they go to did: ask what they would find. `into` is the payee the
   * person already has, when the words are being added to it. The page waits for a pause in typing. */
  onWords: (value: string, into?: PayeeView) => void;
  saving?: boolean | undefined;
  /** What the service said when it refused or could not be reached. */
  failure?: string | undefined;
  /** A save was sent and its answer was lost: it is sent again as it was, never as a new one. */
  uncertain?: boolean | undefined;
  /** Save: a new payee, a change, or, with `into`, the words added to a payee the person already has (for
   * a check, the check given to it). */
  onSave: (values: PayeeFormValues, into?: PayeeView) => void;
  onClose: () => void;
  /** Where focus goes when the sheet closes (the button that opened it). */
  returnFocus?: (() => HTMLElement | null) | undefined;
}): JSX.Element {
  const naming = () => props.mode === "name";
  const check = () => naming() && (props.check ?? false);
  const [values, setValues] = createSignal<PayeeFormValues>(props.initial);
  /** The payee the name is, when the person already has it: the words go to it. */
  const existing = createMemo(() =>
    naming() && props.payees ? payeeNamed(values().name, props.payees) : undefined,
  );
  const existingId = createMemo(() => existing()?.id);
  const typedWords = createMemo(() => values().words);
  const choices = createMemo(() =>
    (props.payees ?? [])
      .filter((payee) => !payee.retired)
      .map((payee) => payee.name)
      .sort((a, b) => a.localeCompare(b)),
  );
  const [shown, setShown] = createSignal<PayeeFormErrors>({});
  const [attempt, setAttempt] = createSignal(0);
  let nameInput: HTMLInputElement | undefined;
  const dirty = () => {
    const now = values();
    const first = props.initial;
    return (
      now.name !== first.name ||
      now.words !== first.words ||
      now.note !== first.note ||
      now.retired !== first.retired
    );
  };
  /** What the words find is asked when the sheet opens with words in it, and again whenever the words or the
   * payee they go to change. A check has no words to ask about. */
  createEffect(
    on([typedWords, existingId], ([text], previous) => {
      if (check()) return;
      if (previous === undefined && parseWords(text).length === 0) return;
      props.onWords(text, existing());
    }),
  );
  /** A problem is said until the person changes what it is about: then it goes, and what is still wrong
   * stays said. */
  const set = <K extends keyof PayeeFormValues>(key: K, value: PayeeFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
    if (key === "name") setShown((current) => ({ ...current, name: undefined }));
    if (key === "words") setShown((current) => ({ ...current, words: undefined }));
  };
  const nameHint = () => {
    if (existing()) return check() ? words.fieldNameHaveCheck : words.fieldNameHave;
    return props.payees && naming() ? words.fieldNamePick : words.fieldNameHint;
  };
  const summary = createMemo<FormError[]>(() => {
    const errors = shown();
    return (
      [
        ["name", errors.name],
        ["words", errors.words],
      ] as const
    ).flatMap(([id, message]) => (message ? [{ id: `payee-${id}`, message }] : []));
  });
  const blocked = () => !check() && !props.uncertain && wouldRefuse(props.test);
  const submit = () => {
    if (props.saving) return;
    const errors = formErrors(values(), naming(), check());
    setShown(errors);
    if (hasErrors(errors)) {
      setAttempt((count) => count + 1);
      return;
    }
    props.onSave(values(), existing());
  };
  const saveLabel = () => {
    const into = existing();
    if (into) return words.addTo(into.name);
    return naming() ? words.saveAndName : words.save;
  };
  return (
    <Dialog
      open
      placement="end"
      title={naming() ? words.nameTitle : words.changeTitle}
      closeLabel={words.closeDialog}
      class="rt-payees-sheet rt-payees-formsheet"
      closeOnInteractOutside={!dirty()}
      onOpenChange={(open) => {
        if (!open && !props.saving) props.onClose();
      }}
      initialFocusEl={() => nameInput ?? document.getElementById("payee-name")}
      {...(props.returnFocus ? { finalFocusEl: props.returnFocus } : {})}
      footer={
        <>
          <Button
            variant="quiet"
            label={words.cancel}
            disabled={props.saving ?? false}
            onClick={props.onClose}
          />
          <Button
            variant="primary"
            label={saveLabel()}
            pending={props.saving ?? false}
            pendingLabel={words.saving}
            disabled={blocked()}
            onClick={submit}
          />
        </>
      }
    >
      <form
        class="rt-payees-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        onKeyDown={(event) => {
          // Enter in an open list of payees picks one; it does not save.
          if (
            event.target instanceof HTMLElement &&
            event.target.getAttribute("aria-expanded") === "true"
          )
            return;
          enterSubmits(event, submit);
        }}
      >
        <Show when={props.from}>
          <p class="rt-payees-from">
            <span class="rt-payees-from-label">{words.nameFrom}</span>
            <span class="rt-payees-text">{props.from}</span>
          </p>
        </Show>
        <Show when={check()}>
          <p class="rt-payees-checknote">{words.checkNote}</p>
        </Show>
        <Show when={props.failure}>
          <Notice title={props.failure ?? ""} tone="error" role="alert" />
        </Show>
        <Show when={props.uncertain && !props.failure}>
          <Notice title={words.uncertain} tone="attention" role="status" />
        </Show>
        <Show when={summary().length > 0}>
          <ErrorSummary errors={summary()} attempt={attempt()} title={words.errorsTitle} />
        </Show>
        <Show
          when={naming() && props.payees}
          fallback={
            <TextField
              id="payee-name"
              ref={(element: HTMLInputElement) => {
                nameInput = element;
              }}
              label={words.fieldName}
              hint={nameHint()}
              value={values().name}
              maxLength={NAME_MAX}
              autocomplete="off"
              required
              {...maybeError(shown().name)}
              onInput={(event) => set("name", event.currentTarget.value)}
            />
          }
        >
          <ComboField
            id="payee-name"
            label={words.fieldName}
            hint={nameHint()}
            {...maybeError(shown().name)}
            value={values().name}
            onChange={(value) => set("name", value.slice(0, NAME_MAX))}
            items={choices()}
            showLabel={words.showPayees}
          />
        </Show>
        <Show when={!check()}>
          <TextArea
            id="payee-words"
            label={words.fieldWords}
            hint={words.fieldWordsHint}
            rows={3}
            value={values().words}
            autocomplete="off"
            spellcheck={false}
            {...maybeError(shown().words)}
            onInput={(event) => set("words", event.currentTarget.value)}
          />
          <WhatTheyFind
            typed={parseWords(values().words).length > 0}
            test={props.test}
            checking={props.checking ?? false}
            failed={props.checkFailed ?? false}
          />
        </Show>
        {/* A payee the person already has keeps its own note. */}
        <Show when={!existing()}>
          <TextArea
            id="payee-note"
            label={words.fieldNote}
            hint={words.fieldNoteHint}
            rows={2}
            maxLength={NOTE_MAX}
            value={values().note}
            onInput={(event) => set("note", event.currentTarget.value)}
          />
        </Show>
        <Show when={!naming()}>
          <div class="rt-payees-retired">
            <CheckField
              label={words.fieldRetired}
              checked={values().retired}
              onChange={(retired) => set("retired", retired)}
            />
            <p class="rt-hint">{words.fieldRetiredHint}</p>
          </div>
        </Show>
        <Show when={!check() && (props.hasTaxDetails || existing()?.hasTaxDetails)}>
          <p class="rt-hint">{words.formTax}</p>
        </Show>
      </form>
    </Dialog>
  );
}
