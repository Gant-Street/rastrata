import { createSignal, createUniqueId, Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { Dialog, DialogClose } from "../dialog";
import { SelectField, type SelectItem } from "../select-field";
import { type MemberRole, roleChangeQuestion } from "./role-change";
import { settingsWords } from "./words";

export interface MemberRoleSelectProps {
  /** The person's email address, as the row shows it. */
  who: string;
  you: boolean;
  role: MemberRole;
  /** The roles this person's may be changed to, with the page's word for each. */
  items: readonly SelectItem[];
  disabled?: boolean | undefined;
  /** The change is being saved: the confirm button waits. */
  pending?: boolean | undefined;
  /** Make the change. The dialog, when there was one, closes when this settles. */
  onChange: (role: MemberRole) => unknown;
}

/**
 * The role of one person on the Members page: a select that changes it as it is picked, and asks first for the two
 * changes that are hard to take back (see `roleChangeQuestion`). While it asks, the select still shows the role in
 * force; Cancel leaves it there and puts focus back on the select.
 */
export function MemberRoleSelect(props: MemberRoleSelectProps) {
  const w = settingsWords.members;
  const id = createUniqueId();
  const [asking, setAsking] = createSignal<MemberRole | null>(null);
  const question = () => {
    const to = asking();
    return to === null
      ? null
      : roleChangeQuestion({ who: props.who, you: props.you, from: props.role, to });
  };
  const pick = (value: string) => {
    const to = value as MemberRole;
    if (to === props.role) return;
    if (roleChangeQuestion({ who: props.who, you: props.you, from: props.role, to })) setAsking(to);
    else void props.onChange(to);
  };
  const confirm = async () => {
    const to = asking();
    if (to === null) return;
    try {
      await props.onChange(to);
    } finally {
      setAsking(null);
    }
  };
  return (
    <>
      <SelectField
        id={id}
        label={w.roleOf(props.who)}
        hideLabel
        items={props.items}
        value={props.role}
        disabled={props.disabled}
        onChange={pick}
      />
      <Show when={question()}>
        {(ask) => (
          <Dialog
            open={true}
            role="alertdialog"
            title={ask().title}
            description={ask().body}
            finalFocusEl={() => document.getElementById(id)}
            onOpenChange={(open) => {
              if (!open && props.pending !== true) setAsking(null);
            }}
            footer={
              <>
                <DialogClose {...buttonAttrs({ variant: "secondary" })} disabled={props.pending}>
                  {w.cancel}
                </DialogClose>
                <Button
                  variant={ask().variant}
                  label={ask().confirm}
                  pending={props.pending === true}
                  onClick={() => void confirm()}
                />
              </>
            }
          />
        )}
      </Show>
    </>
  );
}
