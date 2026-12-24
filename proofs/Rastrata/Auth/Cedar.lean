/-
  Cedar-style declarative authorization algebra for Rastrata.

  Modeled after `references/cedar-spec/cedar-lean/Cedar/Spec/{Policy,Response,Authorizer}.lean`
  and `Cedar/Thm/Authorization.lean`: default-deny, explicit `forbid` overrides `permit`,
  policy-order and duplicate independence, and permit/forbid monotonicity.

  Pure Lean 4 core (no Mathlib) so proofs compile in <1 second and remain self-contained.
-/

namespace Rastrata.Auth.Cedar

/-- A policy either permits or explicitly forbids a matching request. -/
inductive Effect where
  | permit
  | forbid
  deriving Repr, DecidableEq

instance : BEq Effect where
  beq a b := decide (a = b)

instance : LawfulBEq Effect where
  eq_of_beq h := of_decide_eq_true h
  rfl := decide_eq_true rfl

/-- The binary authorization decision. -/
inductive Decision where
  | allow
  | deny
  deriving Repr, DecidableEq, BEq

/-- One declarative authorization rule over request type `Req`. -/
structure Policy (Req : Type) where
  id : String
  effect : Effect
  applies : Req → Bool

/-- Authorization result: decision plus the IDs of policies that determined it. -/
structure Response where
  decision : Decision
  determining : List String
  deriving Repr, DecidableEq, BEq

/-- Collect IDs of all policies with the given `effect` whose predicate matches `req`. -/
def satisfiedPolicies {Req : Type} (effect : Effect) (policies : List (Policy Req)) (req : Req) :
    List String :=
  (policies.filter (fun p => p.effect == effect && p.applies req)).map Policy.id

/-- Cedar core authorizer: allow iff at least one `permit` matches and no `forbid` matches. -/
def isAuthorized {Req : Type} (policies : List (Policy Req)) (req : Req) : Response :=
  let forbids := satisfiedPolicies .forbid policies req
  let permits := satisfiedPolicies .permit policies req
  if forbids.isEmpty && !permits.isEmpty then
    { decision := .allow, determining := permits }
  else
    { decision := .deny, determining := forbids }

/-- Proposition: some policy in `policies` with `effect` matches `req`. -/
def HasSatisfiedEffect {Req : Type} (effect : Effect) (policies : List (Policy Req)) (req : Req) :
    Prop :=
  ∃ p ∈ policies, p.effect = effect ∧ p.applies req = true

abbrev IsExplicitlyPermitted {Req : Type} (policies : List (Policy Req)) (req : Req) : Prop :=
  HasSatisfiedEffect .permit policies req

abbrev IsExplicitlyForbidden {Req : Type} (policies : List (Policy Req)) (req : Req) : Prop :=
  HasSatisfiedEffect .forbid policies req

private theorem satisfiedPolicies_isEmpty_iff {Req : Type} (effect : Effect)
    (policies : List (Policy Req)) (req : Req) :
    (satisfiedPolicies effect policies req).isEmpty = true ↔
      ¬ HasSatisfiedEffect effect policies req := by
  unfold satisfiedPolicies HasSatisfiedEffect
  constructor
  · intro hEmpty ⟨p, hpMem, hpEff, hpMatch⟩
    have hInFilter : p ∈ policies.filter (fun q => q.effect == effect && q.applies req) := by
      rw [List.mem_filter]
      exact ⟨hpMem, by simp [hpEff, hpMatch]⟩
    have hInMap : p.id ∈ (policies.filter (fun q => q.effect == effect && q.applies req)).map Policy.id :=
      List.mem_map_of_mem hInFilter
    rw [List.isEmpty_iff] at hEmpty
    rw [hEmpty] at hInMap
    cases hInMap
  · intro hNo
    rw [List.isEmpty_iff]
    cases h : (policies.filter (fun q => q.effect == effect && q.applies req)).map Policy.id with
    | nil => rfl
    | cons x xs =>
      exfalso
      have hx : x ∈ (policies.filter (fun q => q.effect == effect && q.applies req)).map Policy.id := by
        rw [h]; exact List.mem_cons_self
      rcases List.mem_map.mp hx with ⟨p, hpFilter, _⟩
      rw [List.mem_filter] at hpFilter
      rcases hpFilter with ⟨hpMem, hpPred⟩
      simp only [Bool.and_eq_true, beq_iff_eq] at hpPred
      exact hNo ⟨p, hpMem, hpPred.1, hpPred.2⟩

private theorem satisfiedPolicies_not_isEmpty_iff {Req : Type} (effect : Effect)
    (policies : List (Policy Req)) (req : Req) :
    (!(satisfiedPolicies effect policies req).isEmpty) = true ↔
      HasSatisfiedEffect effect policies req := by
  cases h : (satisfiedPolicies effect policies req).isEmpty
  · simp only [Bool.not_false, true_iff]
    exact Classical.byContradiction fun hNo => by
      have hT := (satisfiedPolicies_isEmpty_iff effect policies req).mpr hNo
      rw [h] at hT
      cases hT
  · simp only [Bool.not_true, Bool.false_eq_true, false_iff]
    exact (satisfiedPolicies_isEmpty_iff effect policies req).mp h

/-- Cedar Theorem 1: Any satisfied `forbid` policy forces `.deny`, overriding any `permit`. -/
theorem forbid_trumps_permit {Req : Type} (policies : List (Policy Req)) (req : Req) :
    IsExplicitlyForbidden policies req →
    (isAuthorized policies req).decision = .deny := by
  intro hForbid
  unfold isAuthorized
  have hNotEmpty : (satisfiedPolicies .forbid policies req).isEmpty = false := by
    cases h : (satisfiedPolicies .forbid policies req).isEmpty
    · rfl
    · exfalso
      exact (satisfiedPolicies_isEmpty_iff .forbid policies req).mp h hForbid
  simp [hNotEmpty]

/-- Cedar Theorem 2: Default deny — without a satisfied `permit`, the decision is always `.deny`. -/
theorem default_deny {Req : Type} (policies : List (Policy Req)) (req : Req) :
    ¬ IsExplicitlyPermitted policies req →
    (isAuthorized policies req).decision = .deny := by
  intro hNoPermit
  unfold isAuthorized
  have hEmpty : (satisfiedPolicies .permit policies req).isEmpty = true :=
    (satisfiedPolicies_isEmpty_iff .permit policies req).mpr hNoPermit
  simp [hEmpty]

/-- Cedar Theorem 3: `.allow` holds only if an explicit `permit` policy is satisfied. -/
theorem allowed_only_if_explicitly_permitted {Req : Type} (policies : List (Policy Req))
    (req : Req) :
    (isAuthorized policies req).decision = .allow →
    IsExplicitlyPermitted policies req := by
  intro hAllow
  exact Classical.byContradiction fun hNoPermit => by
    have hDeny := default_deny policies req hNoPermit
    rw [hDeny] at hAllow
    cases hAllow

/-- Cedar Theorem 4: Exact characterization of `.allow`. -/
theorem allowed_iff_explicitly_permitted_and_not_denied {Req : Type} (policies : List (Policy Req))
    (req : Req) :
    (isAuthorized policies req).decision = .allow ↔
      IsExplicitlyPermitted policies req ∧ ¬ IsExplicitlyForbidden policies req := by
  unfold isAuthorized
  by_cases hCond :
      ((satisfiedPolicies .forbid policies req).isEmpty &&
        !(satisfiedPolicies .permit policies req).isEmpty) = true
  · simp only [hCond, ↓reduceIte, true_iff]
    simp only [Bool.and_eq_true] at hCond
    exact ⟨(satisfiedPolicies_not_isEmpty_iff .permit policies req).mp hCond.2,
      (satisfiedPolicies_isEmpty_iff .forbid policies req).mp hCond.1⟩
  · simp only [hCond, ↓reduceIte, reduceCtorEq, false_iff]
    intro ⟨hPermit, hNoForbid⟩
    apply hCond
    simp only [Bool.and_eq_true]
    exact ⟨(satisfiedPolicies_isEmpty_iff .forbid policies req).mpr hNoForbid,
      (satisfiedPolicies_not_isEmpty_iff .permit policies req).mpr hPermit⟩

/-- Cedar Theorem 5: Exact characterization of `.deny`. -/
theorem denied_iff_explicitly_denied_or_not_permitted {Req : Type} (policies : List (Policy Req))
    (req : Req) :
    (isAuthorized policies req).decision = .deny ↔
      IsExplicitlyForbidden policies req ∨ ¬ IsExplicitlyPermitted policies req := by
  cases hDec : (isAuthorized policies req).decision with
  | allow =>
    have h := (allowed_iff_explicitly_permitted_and_not_denied policies req).mp hDec
    simp only [reduceCtorEq, false_iff]
    intro hOr
    rcases hOr with hF | hNP
    · exact h.2 hF
    · exact hNP h.1
  | deny =>
    simp only [true_iff]
    by_cases hF : IsExplicitlyForbidden policies req
    · exact Or.inl hF
    · right
      intro hP
      have hAllow := (allowed_iff_explicitly_permitted_and_not_denied policies req).mpr ⟨hP, hF⟩
      rw [hDec] at hAllow
      cases hAllow

/-- Cedar Theorem 6: Adding a `permit` policy preserves an existing `.allow`. -/
theorem unchanged_allow_when_add_permit {Req : Type} (policies : List (Policy Req))
    (p : Policy Req) (req : Req) :
    p.effect = .permit →
    (isAuthorized policies req).decision = .allow →
    (isAuthorized (p :: policies) req).decision = .allow := by
  intro hpEff hAllow
  rw [allowed_iff_explicitly_permitted_and_not_denied] at hAllow ⊢
  rcases hAllow with ⟨⟨q, hqMem, hqEff, hqMatch⟩, hNoForbid⟩
  refine ⟨⟨q, List.mem_cons_of_mem p hqMem, hqEff, hqMatch⟩, ?_⟩
  intro ⟨r, hrMem, hrEff, hrMatch⟩
  rcases List.mem_cons.mp hrMem with rfl | hrTail
  · rw [hpEff] at hrEff; cases hrEff
  · exact hNoForbid ⟨r, hrTail, hrEff, hrMatch⟩

/-- Cedar Theorem 7: Adding a `forbid` policy preserves an existing `.deny`. -/
theorem unchanged_deny_when_add_forbid {Req : Type} (policies : List (Policy Req))
    (p : Policy Req) (req : Req) :
    p.effect = .forbid →
    (isAuthorized policies req).decision = .deny →
    (isAuthorized (p :: policies) req).decision = .deny := by
  intro hpEff hDeny
  rw [denied_iff_explicitly_denied_or_not_permitted] at hDeny ⊢
  rcases hDeny with ⟨q, hqMem, hqEff, hqMatch⟩ | hNoPermit
  · exact Or.inl ⟨q, List.mem_cons_of_mem p hqMem, hqEff, hqMatch⟩
  · right
    intro ⟨r, hrMem, hrEff, hrMatch⟩
    rcases List.mem_cons.mp hrMem with rfl | hrTail
    · rw [hpEff] at hrEff; cases hrEff
    · exact hNoPermit ⟨r, hrTail, hrEff, hrMatch⟩

/-- Cedar Theorem 8: Decision is invariant under policy reordering and deduplication. -/
theorem decision_order_and_dup_independent {Req : Type}
    (ps₁ ps₂ : List (Policy Req)) (req : Req)
    (hEquiv : ∀ p, p ∈ ps₁ ↔ p ∈ ps₂) :
    (isAuthorized ps₁ req).decision = (isAuthorized ps₂ req).decision := by
  have hEff : ∀ eff, HasSatisfiedEffect eff ps₁ req ↔ HasSatisfiedEffect eff ps₂ req := by
    intro eff
    constructor
    · intro ⟨p, hpMem, hpEff, hpMatch⟩
      exact ⟨p, (hEquiv p).mp hpMem, hpEff, hpMatch⟩
    · intro ⟨p, hpMem, hpEff, hpMatch⟩
      exact ⟨p, (hEquiv p).mpr hpMem, hpEff, hpMatch⟩
  cases h₁ : (isAuthorized ps₁ req).decision with
  | allow =>
    have ⟨hP, hNF⟩ := (allowed_iff_explicitly_permitted_and_not_denied ps₁ req).mp h₁
    symm
    exact (allowed_iff_explicitly_permitted_and_not_denied ps₂ req).mpr
      ⟨(hEff .permit).mp hP, fun hF => hNF ((hEff .forbid).mpr hF)⟩
  | deny =>
    have hD := (denied_iff_explicitly_denied_or_not_permitted ps₁ req).mp h₁
    symm
    exact (denied_iff_explicitly_denied_or_not_permitted ps₂ req).mpr
      (hD.elim (fun hF => Or.inl ((hEff .forbid).mp hF))
        (fun hNP => Or.inr (fun hP => hNP ((hEff .permit).mpr hP))))

end Rastrata.Auth.Cedar
