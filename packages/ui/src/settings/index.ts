// The shell's Settings screens: Business, Members, Connections and Move from Xero. Names carry the nouns (Book,
// Connection, Move) because every lane's exports share one namespace.
export { BookFacts, type BookFact } from "./book-facts";
export type { ButtonLinkProps } from "./button-link";
export { ConnectionCard, type ConnectionCardProps } from "./connection-card";
export { MemberRoleSelect, type MemberRoleSelectProps } from "./member-role";
export {
  roleChangeQuestion,
  type MemberRole,
  type RoleChange,
  type RoleQuestion,
} from "./role-change";
export {
  YearStartChange,
  YearStartNote,
  yearStartHasNote,
  type YearStartProps,
  type YearStartReview,
  type YearStartStage,
} from "./year-start";
export { settingsWords } from "./words";
