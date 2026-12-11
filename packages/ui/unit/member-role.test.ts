import { describe, expect, test } from "bun:test";
import { type MemberRole, roleChangeQuestion } from "../src/settings/role-change";

const ROLES: readonly MemberRole[] = ["owner", "admin", "accountant", "member"];

// Two role changes are hard to take back, and only those two are asked about first, as GitHub, Google Workspace
// and QuickBooks ask: making someone an owner, and lowering your own role. Every other change is made as it is
// picked, and can be changed back the same way.
describe("which role changes Members asks about first", () => {
  test("making someone else an owner is asked, in plain words", () => {
    expect(
      roleChangeQuestion({ who: "j.smith@example.com", you: false, from: "member", to: "owner" }),
    ).toEqual({
      title: "Make j.smith@example.com an owner?",
      body: "They will be able to do everything you can, including changing anyone's access to these books, yours too.",
      confirm: "Make owner",
      variant: "primary",
    });
  });

  test("lowering your own role is asked, and says what you lose and who can undo it", () => {
    const question = roleChangeQuestion({
      who: "a.jones@example.com",
      you: true,
      from: "owner",
      to: "accountant",
    });
    expect(question?.title).toBe("Make yourself an accountant?");
    expect(question?.body).toBe(
      "You will no longer be able to change who has access to these books. Only an owner can change your role back.",
    );
    expect(question?.confirm).toBe("Change my role");
    expect(question?.variant).toBe("danger");
    for (const to of ["admin", "accountant", "member"] as const)
      expect(roleChangeQuestion({ who: "a", you: true, from: "owner", to })?.body).toMatch(
        /^You will .+\. Only an owner can change your role back\.$/,
      );
  });

  test("every other change is made as it is picked", () => {
    for (const from of ROLES)
      for (const to of ROLES) {
        const asked = roleChangeQuestion({ who: "j.smith@example.com", you: false, from, to });
        expect(asked !== null).toBe(from !== to && to === "owner");
      }
    expect(roleChangeQuestion({ who: "a", you: false, from: "owner", to: "member" })).toBeNull();
    expect(roleChangeQuestion({ who: "a", you: true, from: "owner", to: "owner" })).toBeNull();
  });
});
