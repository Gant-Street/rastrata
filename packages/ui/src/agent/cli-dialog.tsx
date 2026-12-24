import type { JSX } from "solid-js";
import { Dialog } from "../dialog";
import { AgentConnect } from "./connect";
import type { AgentChoice, AgentChoiceId } from "./types";
import { words } from "./words";

/**
 * Modal dialog for connecting a command-line agent (Stripe / GitHub / Midday "Create key" pattern):
 * pick an access level, generate a one-time `rastrata connect` command, and copy it.
 */
export function AgentCliDialog(props: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly choices: readonly AgentChoice[];
  readonly choice: AgentChoiceId;
  readonly onChoice: (choice: AgentChoiceId) => void;
  readonly command: string | null;
  readonly onGetCommand?: (() => void) | undefined;
  readonly pending?: boolean | undefined;
  readonly problem?: string | undefined;
  readonly once?: boolean | undefined;
  readonly ranOut?: boolean | undefined;
  readonly connected?: string | undefined;
  readonly installHref?: string | undefined;
  readonly children?: JSX.Element;
}): JSX.Element {
  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={words.cliDialogTitle}
      description={words.cliDialogDescription}
      closeLabel={words.cliDialogClose}
      class="rt-agent-cli-dialog"
    >
      <AgentConnect
        bare
        choices={props.choices}
        choice={props.choice}
        onChoice={props.onChoice}
        command={props.command}
        onGetCommand={props.onGetCommand}
        pending={props.pending}
        problem={props.problem}
        once={props.once}
        ranOut={props.ranOut}
        connected={props.connected}
        installHref={props.installHref}
      >
        {props.children}
      </AgentConnect>
    </Dialog>
  );
}
