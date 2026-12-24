/-
  Formal Cedar-style authorization model and security proofs for Rastrata.

  Faithfully models:
  1. `packages/application/src/agent/{member,token}.ts` (roles, grantable scopes, normalization)
  2. `packages/application/src/slices/agent/access.ts` & `packages/application/src/http.ts`
     (principal resolution, workspace/book isolation, read-only lapsed subscriptions,
     retired books, plugin/service confinement, handler-level forbids)
  3. `apps/control-worker/src/{invitations,members,agent-keys,billing}.ts`
     (role hierarchy, last-owner / billing-owner protection, billing read-only state machine)

  Proves 12 end-to-end security theorems with zero `sorry`, and links `authorize` directly
  to `Cedar.isAuthorized` (`authorize_eq_cedar`).
-/
import Rastrata.Auth.Cedar

namespace Rastrata.Auth.Policy

open Rastrata.Auth.Cedar

/-- All 7 business permissions in `@rastrata/application`. -/
inductive Permission where
  | read
  | draft
  | post
  | configure
  | correct
  | close
  | provision
  deriving Repr, DecidableEq

instance : BEq Permission where
  beq a b := decide (a = b)

instance : LawfulBEq Permission where
  eq_of_beq h := of_decide_eq_true h
  rfl := decide_eq_true rfl

/-- The 4 workspace member roles (`agent/member.ts`). -/
inductive WorkspaceRole where
  | owner
  | admin
  | accountant
  | member
  deriving Repr, DecidableEq

instance : BEq WorkspaceRole where
  beq a b := decide (a = b)

instance : LawfulBEq WorkspaceRole where
  eq_of_beq h := of_decide_eq_true h
  rfl := decide_eq_true rfl

/-- Lifecycle status of an `rst_` agent token or `rsp_` plugin token. -/
inductive TokenStatus where
  | active
  | revoked
  | expired
  deriving Repr, DecidableEq

instance : BEq TokenStatus where
  beq a b := decide (a = b)

instance : LawfulBEq TokenStatus where
  eq_of_beq h := of_decide_eq_true h
  rfl := decide_eq_true rfl

/-- Resolved principal kind (`packages/application/src/http.ts`). -/
inductive PrincipalKind where
  | owner
  | member
  | token
  | plugin
  | service
  deriving Repr, DecidableEq

instance : BEq PrincipalKind where
  beq a b := decide (a = b)

instance : LawfulBEq PrincipalKind where
  eq_of_beq h := of_decide_eq_true h
  rfl := decide_eq_true rfl

/-- Exact permission list for each workspace role (`agent/member.ts:20-25`). -/
def rolePermissions : WorkspaceRole → List Permission
  | .owner => [.read, .draft, .post, .configure, .correct, .close, .provision]
  | .admin => [.read, .draft, .post, .configure, .correct, .close]
  | .accountant => [.read, .draft, .post, .correct, .close]
  | .member => [.read, .draft]

/-- Permissions an agent token may hold (`agent/token.ts:21-28`); never includes `.provision`. -/
def grantablePermissions : List Permission :=
  [.read, .draft, .post, .configure, .correct, .close]

/-- Permissions retained by members/agents on a read-only workspace (`http.ts:94`). -/
def readOnlyPermissions : List Permission :=
  [.read, .configure]

/-- Exact 15 operations a control-plane service key may call (`http.ts:75-91`). -/
def serviceOperations : List String :=
  [ "members.list", "members.add", "members.setRole", "members.remove"
  , "book.retire", "book.unretire"
  , "banks.offer", "banks.receive"
  , "stripe.link", "stripe.receive"
  , "plugins.install", "plugins.status", "plugins.push"
  , "book.access", "book.usage"
  ]

/-- Operations strictly reserved for control-plane service credentials (`requireControlPlane`). -/
def controlPlaneOnlyOps : List String :=
  ["book.access", "book.usage", "banks.offer", "banks.receive", "stripe.link"]

/-- Operations managed by control plane or local owner, forbidden for hosted members (`requireControlPlaneOrLocalOwner`). -/
def controlPlaneOrLocalOwnerOps : List String :=
  ["members.add", "members.setRole", "members.remove", "book.retire", "book.unretire"]

/-- Operations a plugin token may call (`http.ts:495-499`). -/
def pluginOperations : List String :=
  ["plugins.status", "plugins.push"]

/-- Operations valid for evidence downloads when `access.operations` is restricted (`http.ts:777-783`). -/
def evidenceOperations : List String :=
  ["entries.annotation", "inbox.get", "inbox.list"]

/-- List intersection preserving order from `xs`. -/
def intersectPerms (xs ys : List Permission) : List Permission :=
  xs.filter (fun p => ys.contains p)

/-- Deduplicate a list of permissions while preserving canonical `grantablePermissions` order. -/
def canonicalGrantable (xs : List Permission) : List Permission :=
  grantablePermissions.filter (fun p => xs.contains p)

/-- Validate and normalize requested scopes for a new agent token (`agent/token.ts:219-247`). -/
def normalizePermissions (requested : List Permission) (holder : List Permission) :
    Except String (List Permission) :=
  if requested.isEmpty then
    .error "empty_permissions"
  else if requested.contains .provision then
    .error "provision_not_grantable"
  else if !requested.contains .read then
    .error "read_required"
  else if requested.any (fun p => !holder.contains p) then
    .error "exceeds_holder_permissions"
  else
    .ok (canonicalGrantable requested)

/-- Status precedence for `rst_`/`rsp_` tokens (`agent/token.ts`): revoked always beats expired. -/
def tokenStatusOf (revoked : Bool) (expiresAtMs : Int) (nowMs : Int) : TokenStatus :=
  if revoked then .revoked
  else if expiresAtMs <= nowMs then .expired
  else .active

/-- Raw credential presented to the book service / hosted front door. -/
inductive Credential where
  | none (ownerKeyRequired : Bool)
  | invalid
  | ownerKey (keyValid : Bool) (hasExplicitHeader : Bool)
  | member (role : Option WorkspaceRole) (tokenBookId : String)
  | hostedAgent (role : Option WorkspaceRole) (scopes : List Permission) (tokenBookId : String)
  | localToken (scopes : List Permission) (status : TokenStatus)
  | pluginToken (pluginId : String) (status : TokenStatus)
  | service
  deriving Repr, DecidableEq

/-- Full request context for authorizing one call against a book. -/
structure AuthContext where
  targetBookId : String
  basePermissions : List Permission
  bookRetired : Bool
  bookReadOnly : Bool
  credential : Credential
  deriving Repr, DecidableEq

/-- Route / operation target being authorized. -/
inductive RouteKind where
  | operation
      (name : String)
      (opPerm : Permission)
      (writes : Bool)
      (bodyBookId : String)
      (commitPerm : Option Permission)
      (addsAccounts : Bool)
      (targetPluginId : Option String)
  | upload (uploadFor : Option String)
  | exportDownload
  | evidenceDownload
  | legacy
  | schema
  | credentialed
  deriving Repr, DecidableEq

/-- Resolved access envelope produced by authentication before route policy checks. -/
structure EffectiveAccess where
  kind : PrincipalKind
  permissions : List Permission
  /-- `none` means all operations permitted by `permissions`; `some ops` restricts to `ops`. -/
  allowedOps : Option (List String)
  /-- `some held` when the book is read-only and this principal was attenuated by read-only mode. -/
  readOnlyHeld : Option (List Permission)
  pluginId : Option String
  hasExplicitHeader : Bool
  deriving Repr, DecidableEq

/-- Exact refusal code or allow decision. -/
structure AuthVerdict where
  decision : Decision
  code : Option String
  deriving Repr, DecidableEq

def allowVerdict : AuthVerdict := { decision := .allow, code := none }
def denyVerdict (c : String) : AuthVerdict := { decision := .deny, code := some c }

/-- Whether an operation is allowed in read-only mode (`http.ts:98-105`). -/
def isReadOnlyAllowedOp (name : String) (opPerm : Permission) (writes : Bool) : Bool :=
  (opPerm == .read && !writes) || name == "export.create"

/-- Resolve a raw `Credential` against the book state (`access.ts` + `http.ts:248-330` + `hosted.ts`). -/
def effectiveAccess (ctx : AuthContext) : Except String EffectiveAccess :=
  match ctx.credential with
  | .none ownerKeyRequired =>
    if ownerKeyRequired then .error "authentication_required"
    else .ok
      { kind := .owner
      , permissions := ctx.basePermissions
      , allowedOps := none
      , readOnlyHeld := none
      , pluginId := none
      , hasExplicitHeader := false
      }
  | .invalid => .error "token_invalid"
  | .ownerKey matched explicit =>
    if !matched then .error "token_invalid"
    else .ok
      { kind := .owner
      , permissions := ctx.basePermissions
      , allowedOps := none
      , readOnlyHeld := none
      , pluginId := none
      , hasExplicitHeader := explicit
      }
  | .member roleOpt tokenBookId =>
    if tokenBookId != ctx.targetBookId then .error "book_scope_mismatch"
    else if ctx.bookRetired then .error "book_retired"
    else match roleOpt with
      | none => .error "not_a_member"
      | some role =>
        let held := intersectPerms (rolePermissions role) ctx.basePermissions
        if ctx.bookReadOnly then
          .ok
            { kind := .member
            , permissions := intersectPerms held readOnlyPermissions
            , allowedOps := some ["__READ_ONLY__"]
            , readOnlyHeld := some held
            , pluginId := none
            , hasExplicitHeader := true
            }
        else
          .ok
            { kind := .member
            , permissions := held
            , allowedOps := none
            , readOnlyHeld := none
            , pluginId := none
            , hasExplicitHeader := true
            }
  | .hostedAgent roleOpt scopes tokenBookId =>
    if tokenBookId != ctx.targetBookId then .error "book_scope_mismatch"
    else if ctx.bookRetired then .error "book_retired"
    else match roleOpt with
      | none => .error "not_a_member"
      | some role =>
        let roleHeld := intersectPerms (rolePermissions role) ctx.basePermissions
        let scopeMask (p : Permission) : Bool := p != .provision && scopes.contains p
        if ctx.bookReadOnly then
          let perms := (intersectPerms roleHeld readOnlyPermissions).filter scopeMask
          let held := roleHeld.filter scopeMask
          .ok
            { kind := .token
            , permissions := perms
            , allowedOps := some ["__READ_ONLY__"]
            , readOnlyHeld := some held
            , pluginId := none
            , hasExplicitHeader := true
            }
        else
          let perms := roleHeld.filter scopeMask
          .ok
            { kind := .token
            , permissions := perms
            , allowedOps := none
            , readOnlyHeld := none
            , pluginId := none
            , hasExplicitHeader := true
            }
  | .localToken scopes status =>
    match status with
    | .revoked => .error "token_revoked"
    | .expired => .error "token_expired"
    | .active =>
      let stored := intersectPerms scopes grantablePermissions
      .ok
        { kind := .token
        , permissions := intersectPerms ctx.basePermissions stored
        , allowedOps := none
        , readOnlyHeld := none
        , pluginId := none
        , hasExplicitHeader := true
        }
  | .pluginToken pid status =>
    match status with
    | .revoked => .error "token_revoked"
    | .expired => .error "token_expired"
    | .active =>
      let held := intersectPerms ctx.basePermissions [.read, .draft]
      if ctx.bookReadOnly then
        .ok
          { kind := .plugin
          , permissions := intersectPerms held [.read]
          , allowedOps := some ["__PLUGIN_READ_ONLY__"]
          , readOnlyHeld := some (intersectPerms held [.draft])
          , pluginId := some pid
          , hasExplicitHeader := true
          }
      else
        .ok
          { kind := .plugin
          , permissions := held
          , allowedOps := some pluginOperations
          , readOnlyHeld := none
          , pluginId := some pid
          , hasExplicitHeader := true
          }
  | .service =>
    .ok
      { kind := .service
      , permissions := intersectPerms [.read, .provision, .draft] ctx.basePermissions
      , allowedOps := some serviceOperations
      , readOnlyHeld := none
      , pluginId := none
      , hasExplicitHeader := true
      }

/-- Check whether an operation is permitted by `access.allowedOps`. -/
def opInAllowedOps (access : EffectiveAccess) (name : String) (opPerm : Permission) (writes : Bool) : Bool :=
  match access.allowedOps with
  | none => true
  | some ["__READ_ONLY__"] => isReadOnlyAllowedOp name opPerm writes
  | some ["__PLUGIN_READ_ONLY__"] => name == "plugins.status" && !writes
  | some ops => ops.contains name

/-- Check whether `access.allowedOps` permits downloading exports (`export.create`). -/
def exportInAllowedOps (access : EffectiveAccess) : Bool :=
  opInAllowedOps access "export.create" .configure true

/-- Check whether `access.allowedOps` permits downloading evidence. -/
def evidenceInAllowedOps (access : EffectiveAccess) : Bool :=
  match access.allowedOps with
  | none => true
  | some ["__READ_ONLY__"] => true
  | some ops => evidenceOperations.any (fun op => ops.contains op)

/-- Require a permission on `EffectiveAccess`, distinguishing `workspace_read_only` from `permission_denied`. -/
def checkPerm (access : EffectiveAccess) (perm : Permission) : Option String :=
  if access.permissions.contains perm then
    none
  else match access.readOnlyHeld with
    | some held =>
      if held.contains perm then some "workspace_read_only" else some "permission_denied"
    | none => some "permission_denied"

/-- Effective permission needed for an operation, resolving `operations.commit`. -/
def effectiveOpPerm (name : String) (opPerm : Permission) (commitPerm : Option Permission) : Option Permission :=
  if name == "operations.commit" then commitPerm else some opPerm

/-- Extra handler-level permission/principal guard after HTTP gate passes. -/
def checkHandlerGuard (access : EffectiveAccess) (name : String) (addsAccounts : Bool)
    (targetPluginId : Option String) : Option String :=
  if controlPlaneOnlyOps.contains name then
    if access.kind == .service then none else some "service_only"
  else if controlPlaneOrLocalOwnerOps.contains name then
    if access.kind == .member then some "service_only" else none
  else if name == "plugins.status" || name == "plugins.push" then
    match access.kind, access.pluginId, targetPluginId with
    | .plugin, some pid, some tid =>
      if pid == tid then none else some "plugin_scope_denied"
    | .plugin, _, _ => some "plugin_scope_denied"
    | _, _, _ => none
  else if name == "changes.review" then
    if access.kind == .token || access.kind == .service then some "review_needs_a_person" else none
  else if name == "journal.post" then
    checkPerm access .draft
  else if name == "inbox.recategorize" then
    match checkPerm access .draft with
    | some err => some err
    | none => checkPerm access .post
  else if name == "history.import" && addsAccounts then
    checkPerm access .configure
  else
    none

/-- Full route authorization returning exact decision + TS refusal error code. -/
def authorize (ctx : AuthContext) (route : RouteKind) : AuthVerdict :=
  match effectiveAccess ctx with
  | .error code => denyVerdict code
  | .ok access =>
    match route with
    | .schema => allowVerdict
    | .legacy =>
      match access.kind with
      | .owner => allowVerdict
      | .token => denyVerdict "token_scope_denied"
      | .member | .plugin | .service => denyVerdict "scope_denied"
    | .credentialed =>
      if !access.hasExplicitHeader then denyVerdict "authentication_required"
      else if access.kind == .plugin then denyVerdict "permission_denied"
      else match checkPerm access .read with
        | some err => denyVerdict err
        | none => allowVerdict
    | .upload uploadFor =>
      if access.kind == .plugin && uploadFor != some "plugin" && uploadFor != some "evidence" then
        denyVerdict "permission_denied"
      else match checkPerm access .draft with
        | some err => denyVerdict err
        | none =>
          if access.kind == .service && uploadFor != some "stripe" && uploadFor != some "plugin" && uploadFor != some "evidence" then
            denyVerdict "permission_denied"
          else
            allowVerdict
    | .exportDownload =>
      match checkPerm access .configure with
      | some err => denyVerdict err
      | none =>
        if !exportInAllowedOps access then denyVerdict "permission_denied"
        else allowVerdict
    | .evidenceDownload =>
      if access.kind == .plugin then denyVerdict "permission_denied"
      else match checkPerm access .read with
        | some err => denyVerdict err
        | none =>
          if !evidenceInAllowedOps access then denyVerdict "permission_denied"
          else allowVerdict
    | .operation name opPerm writes bodyBookId commitPerm addsAccounts targetPluginId =>
      if access.kind == .plugin && !pluginOperations.contains name then
        denyVerdict "permission_denied"
      else
        let servicePluginInstall := access.kind == .service && name == "plugins.install"
        let prePermErr :=
          if name == "operations.commit" || servicePluginInstall then none
          else checkPerm access opPerm
        match prePermErr with
        | some err => denyVerdict err
        | none =>
          let deferReadOnlyCommit := name == "operations.commit" && access.readOnlyHeld.isSome
          let preOpErr :=
            if deferReadOnlyCommit || opInAllowedOps access name opPerm writes then none
            else match access.readOnlyHeld with
              | some held =>
                if held.contains opPerm then some "workspace_read_only" else some "permission_denied"
              | none => some "permission_denied"
          match preOpErr with
          | some err => denyVerdict err
          | none =>
            if bodyBookId != ctx.targetBookId then
              denyVerdict "book_scope_mismatch"
            else if name == "operations.commit" then
              match commitPerm with
              | none => denyVerdict "unknown_operation_kind"
              | some cp =>
                match checkPerm access cp with
                | some err => denyVerdict err
                | none =>
                  if !opInAllowedOps access name opPerm writes then
                    match access.readOnlyHeld with
                    | some held =>
                      if held.contains cp then denyVerdict "workspace_read_only"
                      else denyVerdict "permission_denied"
                    | none => denyVerdict "permission_denied"
                  else
                    allowVerdict
            else
              match checkHandlerGuard access name addsAccounts targetPluginId with
              | some err => denyVerdict err
              | none => allowVerdict

/-- Declarative Cedar policy representation of Rastrata's authorization boundary. -/
structure EvalReq where
  ctx : AuthContext
  route : RouteKind

def rastrataPolicies : List (Policy EvalReq) :=
  [ -- Explicit permits: every route requires valid authentication plus its route-level grant.
    { id := "permit_schema"
      effect := .permit
      applies := fun r =>
        match effectiveAccess r.ctx, r.route with
        | .ok _, .schema => true
        | _, _ => false }
  , { id := "permit_legacy_owner"
      effect := .permit
      applies := fun r =>
        match effectiveAccess r.ctx, r.route with
        | .ok a, .legacy => a.kind == .owner
        | _, _ => false }
  , { id := "permit_credentialed_read"
      effect := .permit
      applies := fun r =>
        match effectiveAccess r.ctx, r.route with
        | .ok a, .credentialed => a.hasExplicitHeader && a.permissions.contains .read
        | _, _ => false }
  , { id := "permit_upload_draft"
      effect := .permit
      applies := fun r =>
        match effectiveAccess r.ctx, r.route with
        | .ok a, .upload _ => a.permissions.contains .draft
        | _, _ => false }
  , { id := "permit_export_configure"
      effect := .permit
      applies := fun r =>
        match effectiveAccess r.ctx, r.route with
        | .ok a, .exportDownload => a.permissions.contains .configure && exportInAllowedOps a
        | _, _ => false }
  , { id := "permit_evidence_read"
      effect := .permit
      applies := fun r =>
        match effectiveAccess r.ctx, r.route with
        | .ok a, .evidenceDownload => a.permissions.contains .read && evidenceInAllowedOps a
        | _, _ => false }
  , { id := "permit_operation_by_permission"
      effect := .permit
      applies := fun r =>
        match effectiveAccess r.ctx, r.route with
        | .ok a, .operation name opPerm writes _ commitPerm _ _ =>
          let servicePluginInstall := a.kind == .service && name == "plugins.install"
          let hasPerm :=
            if servicePluginInstall then true
            else match effectiveOpPerm name opPerm commitPerm with
              | some p => a.permissions.contains p
              | none => false
          hasPerm && opInAllowedOps a name opPerm writes
        | _, _ => false }
  -- Explicit forbids (override any permit via `Cedar.forbid_trumps_permit`):
  , { id := "forbid_wrong_body_book"
      effect := .forbid
      applies := fun r =>
        match r.route with
        | .operation _ _ _ bodyBookId _ _ _ => bodyBookId != r.ctx.targetBookId
        | _ => false }
  , { id := "forbid_plugin_confinement"
      effect := .forbid
      applies := fun r =>
        match effectiveAccess r.ctx, r.route with
        | .ok a, .credentialed => a.kind == .plugin
        | .ok a, .evidenceDownload => a.kind == .plugin
        | .ok a, .upload uploadFor =>
          a.kind == .plugin && uploadFor != some "plugin" && uploadFor != some "evidence"
        | .ok a, .operation name _ _ _ _ _ _ =>
          a.kind == .plugin && !pluginOperations.contains name
        | _, _ => false }
  , { id := "forbid_service_upload_scope"
      effect := .forbid
      applies := fun r =>
        match effectiveAccess r.ctx, r.route with
        | .ok a, .upload uploadFor =>
          a.kind == .service && uploadFor != some "stripe" && uploadFor != some "plugin" && uploadFor != some "evidence"
        | _, _ => false }
  , { id := "forbid_handler_guards"
      effect := .forbid
      applies := fun r =>
        match effectiveAccess r.ctx, r.route with
        | .ok a, .operation name _ _ _ _ addsAccounts targetPluginId =>
          if name == "operations.commit" then false
          else (checkHandlerGuard a name addsAccounts targetPluginId).isSome
        | _, _ => false }
  ]

-- =============================================================================
-- Control-plane pure authorization & billing models (`apps/control-worker/src/`)
-- =============================================================================

/-- Role management hierarchy (`invitations.ts:39-40`). -/
def mayManage (actor target : WorkspaceRole) : Bool :=
  match actor with
  | .owner => true
  | .admin => target == .accountant || target == .member
  | .accountant | .member => false

/-- Roles that may be invited (`invitations.ts:22`). -/
def invitableRole : WorkspaceRole → Bool
  | .owner => false
  | .admin | .accountant | .member => true

/-- Whether `actor` may invite someone as `role` (`invitations.ts:22, 70-76`). -/
def canInvite (actor targetRole : WorkspaceRole) : Bool :=
  invitableRole targetRole && mayManage actor targetRole

/-- Whether `actor` may change `targetRole` to `newRole` (`members.ts:69-83`). -/
def canChangeRole (actor targetRole newRole : WorkspaceRole)
    (isReady isLastOwner isBillingOwner : Bool) : Bool :=
  let permitted := actor == .owner || (mayManage actor targetRole && mayManage actor newRole)
  let demotingOwner := targetRole == .owner && newRole != .owner
  isReady && permitted && !(demotingOwner && (isLastOwner || isBillingOwner))

/-- Whether `actor` may remove a member (`members.ts:115-158`). -/
def canRemoveMember (actor targetRole : WorkspaceRole)
    (isSelf isDeleting isLastOwner isBillingOwner : Bool) : Bool :=
  let permitted := isSelf || mayManage actor targetRole
  !isDeleting && permitted && !(targetRole == .owner && isLastOwner) && !isBillingOwner

/-- Whether `actor` may revoke an agent key (`agent-keys.ts:295-305`). -/
def canRevokeAgentKey (actor : WorkspaceRole) (isCreator : Bool)
    (creatorRole : Option WorkspaceRole) : Bool :=
  if isCreator then true
  else if actor == .owner then true
  else if actor == .admin then
    match creatorRole with
    | none => true
    | some r => mayManage .admin r
  else false

/-- Stripe / subscription billing state (`apps/control-worker/src/billing.ts:68-96`). -/
inductive BillingState where
  | complimentary
  | active
  | past_due
  | trialing
  | read_only
  deriving Repr, DecidableEq

instance : BEq BillingState where
  beq a b := decide (a = b)

instance : LawfulBEq BillingState where
  eq_of_beq h := of_decide_eq_true h
  rfl := decide_eq_true rfl

structure BillingFacts where
  complimentary : Bool
  hasSubscription : Bool
  subscriptionStatus : Option String
  trialEndsAtMs : Int
  deriving Repr, DecidableEq

/-- Exact control-plane billing state machine (`billing.ts:79-96`). -/
def billingStateOf (facts : BillingFacts) (nowMs : Int) : BillingState :=
  if facts.complimentary then .complimentary
  else if facts.hasSubscription then
    match facts.subscriptionStatus with
    | some "active" | some "trialing" => .active
    | some "past_due" => .past_due
    | some "unpaid" | some "paused" => .read_only
    | _ => if nowMs < facts.trialEndsAtMs then .trialing else .read_only
  else if nowMs < facts.trialEndsAtMs then .trialing
  else .read_only

def isWritableBillingState (state : BillingState) : Bool :=
  state != .read_only

-- =============================================================================
-- Formal Security Theorems (zero `sorry`)
-- =============================================================================

private theorem checkPerm_eq_none_iff (access : EffectiveAccess) (perm : Permission) :
    checkPerm access perm = none ↔ perm ∈ access.permissions := by
  unfold checkPerm
  by_cases h : perm ∈ access.permissions
  · simp [h]
  · simp only [List.contains_iff_mem, h, ↓reduceIte, iff_false]
    cases access.readOnlyHeld with
    | none => simp
    | some held => by_cases hM : perm ∈ held <;> simp [hM]

private theorem checkPerm_eq_some_not_mem {access : EffectiveAccess} {perm : Permission} {e : String}
    (h : checkPerm access perm = some e) : perm ∉ access.permissions := by
  intro hMem
  have hNone := (checkPerm_eq_none_iff access perm).mpr hMem
  rw [h] at hNone
  cases hNone

private theorem mem_intersectPerms {p : Permission} {xs ys : List Permission} :
    p ∈ intersectPerms xs ys ↔ p ∈ xs ∧ p ∈ ys := by
  unfold intersectPerms
  rw [List.mem_filter]
  simp

/-- Helper: `authorize` returns `.allow` iff its exact boolean condition holds. -/
private def authorizeBool (ctx : AuthContext) (route : RouteKind) : Bool :=
  match effectiveAccess ctx with
  | .error _ => false
  | .ok a =>
    match route with
    | .schema => true
    | .legacy => a.kind == .owner
    | .credentialed => a.hasExplicitHeader && a.kind != .plugin && a.permissions.contains .read
    | .upload uploadFor =>
      let plugOk := !(a.kind == .plugin && uploadFor != some "plugin" && uploadFor != some "evidence")
      let svcOk := !(a.kind == .service && uploadFor != some "stripe" && uploadFor != some "plugin" && uploadFor != some "evidence")
      plugOk && a.permissions.contains .draft && svcOk
    | .exportDownload => a.permissions.contains .configure && exportInAllowedOps a
    | .evidenceDownload => a.kind != .plugin && a.permissions.contains .read && evidenceInAllowedOps a
    | .operation name opPerm writes bodyBookId commitPerm addsAccounts targetPluginId =>
      let plugOk := !(a.kind == .plugin && !pluginOperations.contains name)
      let servicePluginInstall := a.kind == .service && name == "plugins.install"
      let hasPerm :=
        if servicePluginInstall then true
        else match effectiveOpPerm name opPerm commitPerm with
          | some p => a.permissions.contains p
          | none => false
      let guardOk := name == "operations.commit" || (checkHandlerGuard a name addsAccounts targetPluginId).isNone
      plugOk && hasPerm && opInAllowedOps a name opPerm writes && bodyBookId == ctx.targetBookId && guardOk

private theorem authorize_decision_eq_bool (ctx : AuthContext) (route : RouteKind) :
    (authorize ctx route).decision = (if authorizeBool ctx route then .allow else .deny) := by
  unfold authorize authorizeBool
  cases hAcc : effectiveAccess ctx with
  | error e => simp [denyVerdict]
  | ok a =>
    cases route with
    | schema => simp [allowVerdict]
    | legacy =>
      cases hK : a.kind <;> simp [hK, allowVerdict, denyVerdict]
    | credentialed =>
      cases hC : checkPerm a .read with
      | none =>
        have hP := (checkPerm_eq_none_iff a .read).mp hC
        cases hExp : a.hasExplicitHeader <;> cases hK : a.kind <;> simp [hC, hExp, hK, hP, allowVerdict, denyVerdict]
      | some e =>
        have hP := checkPerm_eq_some_not_mem hC
        cases hExp : a.hasExplicitHeader <;> cases hK : a.kind <;> simp [hC, hExp, hK, hP, denyVerdict]
    | upload uploadFor =>
      cases hC : checkPerm a .draft with
      | none =>
        have hD := (checkPerm_eq_none_iff a .draft).mp hC
        cases hK : a.kind <;> cases h1 : (uploadFor == some "plugin") <;>
          cases h2 : (uploadFor == some "evidence") <;> cases h3 : (uploadFor == some "stripe") <;>
          simp [hC, hK, h1, h2, h3, hD, bne, allowVerdict, denyVerdict]
      | some e =>
        have hD := checkPerm_eq_some_not_mem hC
        cases hK : a.kind <;> cases h1 : (uploadFor == some "plugin") <;>
          cases h2 : (uploadFor == some "evidence") <;> cases h3 : (uploadFor == some "stripe") <;>
          simp [hC, hK, h1, h2, h3, hD, bne, denyVerdict]
    | exportDownload =>
      cases hC : checkPerm a .configure with
      | none =>
        have hP := (checkPerm_eq_none_iff a .configure).mp hC
        cases hOp : exportInAllowedOps a <;> simp [hC, hP, hOp, allowVerdict, denyVerdict]
      | some e =>
        have hP := checkPerm_eq_some_not_mem hC
        simp [hC, hP, denyVerdict]
    | evidenceDownload =>
      cases hC : checkPerm a .read with
      | none =>
        have hP := (checkPerm_eq_none_iff a .read).mp hC
        cases hK : a.kind <;> cases hOp : evidenceInAllowedOps a <;> simp [hC, hK, hP, hOp, allowVerdict, denyVerdict]
      | some e =>
        have hP := checkPerm_eq_some_not_mem hC
        cases hK : a.kind <;> simp [hC, hK, hP, denyVerdict]
    | operation name opPerm writes bodyBookId commitPerm addsAccounts targetPluginId =>
      dsimp only
      rcases Bool.eq_false_or_eq_true (a.kind == .plugin && !pluginOperations.contains name) with hPlug | hPlug
      · simp only [hPlug, ↓reduceIte, Bool.not_true, Bool.false_and, Bool.false_eq_true, denyVerdict]
      · simp only [hPlug, Bool.false_eq_true, ↓reduceIte, Bool.not_false, Bool.true_and]
        by_cases hCommit : name = "operations.commit"
        · subst hCommit
          have hNI : ("operations.commit" == "plugins.install") = false := by decide
          simp only [beq_self_eq_true, hNI, Bool.and_false, Bool.true_or, ↓reduceIte,
            effectiveOpPerm, Bool.true_and]
          rcases Bool.eq_false_or_eq_true (opInAllowedOps a "operations.commit" opPerm writes) with hOp | hOp
          · simp only [hOp, Bool.or_true, ↓reduceIte, Bool.and_true]
            rcases Bool.eq_false_or_eq_true (bodyBookId == ctx.targetBookId) with hBody | hBody
            · have hBne : (bodyBookId != ctx.targetBookId) = false := by simp [bne, hBody]
              simp only [hBody, hBne, Bool.false_eq_true, ↓reduceIte, Bool.and_true]
              cases commitPerm with
              | none => simp [denyVerdict]
              | some cp =>
                cases hC : checkPerm a cp with
                | none =>
                  have hP := (checkPerm_eq_none_iff a cp).mp hC
                  simp [hC, hP, allowVerdict]
                | some err =>
                  have hP := checkPerm_eq_some_not_mem hC
                  simp [hC, hP, denyVerdict]
            · have hBne : (bodyBookId != ctx.targetBookId) = true := by simp [bne, hBody]
              simp only [hBody, hBne, ↓reduceIte, Bool.and_false, Bool.false_eq_true, denyVerdict]
          · simp only [hOp, Bool.false_eq_true, Bool.and_false, Bool.false_and, Bool.or_false, ↓reduceIte]
            cases hRo : a.readOnlyHeld with
            | none => simp [denyVerdict]
            | some held =>
              simp only [Option.isSome_some, ↓reduceIte]
              rcases Bool.eq_false_or_eq_true (bodyBookId == ctx.targetBookId) with hBody | hBody
              · have hBne : (bodyBookId != ctx.targetBookId) = false := by simp [bne, hBody]
                simp only [hBne, Bool.false_eq_true, ↓reduceIte]
                cases commitPerm with
                | none => simp [denyVerdict]
                | some cp =>
                  cases hC : checkPerm a cp with
                  | some err => simp [hC, denyVerdict]
                  | none =>
                    by_cases hH : cp ∈ held <;> simp [hC, hH, denyVerdict]
              · have hBne : (bodyBookId != ctx.targetBookId) = true := by simp [bne, hBody]
                simp only [hBne, ↓reduceIte, denyVerdict]
        · have hCB : (name == "operations.commit") = false := beq_false_of_ne hCommit
          simp only [hCB, Bool.false_or, Bool.false_and, effectiveOpPerm]
          rcases Bool.eq_false_or_eq_true (a.kind == .service && name == "plugins.install") with hSvc | hSvc
          · simp only [hSvc, ↓reduceIte, Bool.true_and]
            rcases Bool.eq_false_or_eq_true (opInAllowedOps a name opPerm writes) with hOp | hOp
            · simp only [hOp, ↓reduceIte, Bool.true_and]
              rcases Bool.eq_false_or_eq_true (bodyBookId == ctx.targetBookId) with hBody | hBody
              · have hBne : (bodyBookId != ctx.targetBookId) = false := by simp [bne, hBody]
                simp only [hBody, hBne, Bool.false_eq_true, ↓reduceIte, Bool.true_and]
                cases checkHandlerGuard a name addsAccounts targetPluginId with
                | none => simp [allowVerdict]
                | some err => simp [denyVerdict]
              · have hBne : (bodyBookId != ctx.targetBookId) = true := by simp [bne, hBody]
                simp only [hBody, hBne, ↓reduceIte, Bool.false_and, Bool.false_eq_true, denyVerdict]
            · simp only [hOp, Bool.false_eq_true, ↓reduceIte, Bool.false_and]
              cases a.readOnlyHeld with
              | none => simp [denyVerdict]
              | some held => by_cases hH : opPerm ∈ held <;> simp [hH, denyVerdict]
          · simp only [hSvc, Bool.false_eq_true, ↓reduceIte]
            cases hC : checkPerm a opPerm with
            | some err =>
              have hP := checkPerm_eq_some_not_mem hC
              simp [hP, denyVerdict]
            | none =>
              have hP := (checkPerm_eq_none_iff a opPerm).mp hC
              have hPB : a.permissions.contains opPerm = true := by simp [hP]
              simp only [hPB, Bool.true_and]
              rcases Bool.eq_false_or_eq_true (opInAllowedOps a name opPerm writes) with hOp | hOp
              · simp only [hOp, ↓reduceIte, Bool.true_and]
                rcases Bool.eq_false_or_eq_true (bodyBookId == ctx.targetBookId) with hBody | hBody
                · have hBne : (bodyBookId != ctx.targetBookId) = false := by simp [bne, hBody]
                  simp only [hBody, hBne, Bool.false_eq_true, ↓reduceIte, Bool.true_and]
                  cases checkHandlerGuard a name addsAccounts targetPluginId with
                  | none => simp [allowVerdict]
                  | some err => simp [denyVerdict]
                · have hBne : (bodyBookId != ctx.targetBookId) = true := by simp [bne, hBody]
                  simp only [hBody, hBne, ↓reduceIte, Bool.false_and, Bool.false_eq_true, denyVerdict]
              · simp only [hOp, Bool.false_eq_true, ↓reduceIte, Bool.false_and]
                cases a.readOnlyHeld with
                | none => simp [denyVerdict]
                | some held => by_cases hH : opPerm ∈ held <;> simp [hH, denyVerdict]

private theorem cedar_list_eval {α : Type} (r : α) (ps : List (Policy α)) :
    (Cedar.isAuthorized ps r).decision =
      if ps.any (fun p => p.effect == .permit && p.applies r) &&
         !ps.any (fun p => p.effect == .forbid && p.applies r) then .allow else .deny := by
  unfold Cedar.isAuthorized Cedar.satisfiedPolicies
  have hAny (e : Effect) :
      (ps.filter (fun p => p.effect == e && p.applies r)).isEmpty =
      !ps.any (fun p => p.effect == e && p.applies r) := by
    induction ps with
    | nil => rfl
    | cons p rest ih =>
      simp only [List.filter, List.any]
      cases (p.effect == e && p.applies r) <;> simp [ih]
  simp only [List.isEmpty_map, hAny]
  cases ps.any (fun p => p.effect == .forbid && p.applies r) <;>
  cases ps.any (fun p => p.effect == .permit && p.applies r) <;> rfl

private theorem option_isNone_eq_not_isSome {α : Type} (o : Option α) :
    o.isNone = !o.isSome := by
  cases o <;> rfl

private theorem cedar_decision_eq_bool (ctx : AuthContext) (route : RouteKind) :
    (Cedar.isAuthorized rastrataPolicies { ctx, route }).decision =
      (if authorizeBool ctx route then .allow else .deny) := by
  have hPF : (Effect.permit == Effect.forbid) = false := rfl
  have hFP : (Effect.forbid == Effect.permit) = false := rfl
  rw [cedar_list_eval]
  unfold rastrataPolicies authorizeBool
  cases hAcc : effectiveAccess ctx with
  | error _ => simp [hAcc]
  | ok a =>
    cases route with
    | schema => simp [hAcc]
    | legacy => simp [hAcc]
    | credentialed =>
      simp only [List.any, hAcc, BEq.rfl, hPF, hFP, Bool.true_and, Bool.false_and,
        Bool.false_or, Bool.or_false, bne]
      rcases Bool.eq_false_or_eq_true a.hasExplicitHeader with h1 | h1 <;>
      rcases Bool.eq_false_or_eq_true (a.kind == .plugin) with h2 | h2 <;>
      simp only [h1, h2, Bool.not_true, Bool.not_false, Bool.true_and, Bool.false_and,
        Bool.and_true, Bool.and_false]
    | upload uploadFor =>
      simp only [List.any, hAcc, BEq.rfl, hPF, hFP, Bool.true_and, Bool.false_and,
        Bool.false_or, Bool.or_false]
      rcases Bool.eq_false_or_eq_true (a.kind == .plugin && uploadFor != some "plugin" && uploadFor != some "evidence") with h1 | h1 <;>
      rcases Bool.eq_false_or_eq_true (a.kind == .service && uploadFor != some "stripe" && uploadFor != some "plugin" && uploadFor != some "evidence") with h2 | h2 <;>
      simp only [h1, h2, Bool.not_true, Bool.not_false, Bool.true_and, Bool.false_and,
        Bool.and_true, Bool.and_false, Bool.or_true, Bool.or_false]
    | exportDownload => simp [hAcc]
    | evidenceDownload =>
      simp only [List.any, hAcc, BEq.rfl, hPF, hFP, Bool.true_and, Bool.false_and,
        Bool.false_or, Bool.or_false, bne]
      rcases Bool.eq_false_or_eq_true (a.kind == .plugin) with h1 | h1 <;>
      rcases Bool.eq_false_or_eq_true (evidenceInAllowedOps a) with h3 | h3 <;>
      simp only [h1, h3, Bool.not_true, Bool.not_false, Bool.true_and, Bool.false_and,
        Bool.and_true, Bool.and_false]
    | operation name opPerm writes bodyBookId commitPerm addsAccounts targetPluginId =>
      simp only [List.any, hAcc, BEq.rfl, hPF, hFP, Bool.true_and, Bool.false_and,
        Bool.false_or, Bool.or_false, bne, option_isNone_eq_not_isSome]
      rcases Bool.eq_false_or_eq_true (a.kind == .plugin && !pluginOperations.contains name) with h1 | h1 <;>
      rcases Bool.eq_false_or_eq_true (a.kind == .service && name == "plugins.install") with h2 | h2 <;>
      rcases Bool.eq_false_or_eq_true (opInAllowedOps a name opPerm writes) with h3 | h3 <;>
      rcases Bool.eq_false_or_eq_true (bodyBookId == ctx.targetBookId) with h4 | h4 <;>
      rcases Bool.eq_false_or_eq_true (name == "operations.commit") with h5 | h5 <;>
      rcases Bool.eq_false_or_eq_true (checkHandlerGuard a name addsAccounts targetPluginId).isSome with h6 | h6 <;>
      simp only [h1, h2, h3, h4, h5, h6, Bool.not_true, Bool.not_false, Bool.true_and,
        Bool.false_and, Bool.and_true, Bool.and_false, Bool.or_true, Bool.or_false,
        ↓reduceIte, Bool.false_eq_true]

/-- Theorem 1: `authorize` agrees identically with declarative `Cedar.isAuthorized rastrataPolicies`. -/
theorem authorize_eq_cedar (ctx : AuthContext) (route : RouteKind) :
    (authorize ctx route).decision = (Cedar.isAuthorized rastrataPolicies { ctx, route }).decision := by
  rw [authorize_decision_eq_bool, cedar_decision_eq_bool]

/-- Theorem 2: `normalizePermissions` can never grant `.provision`. -/
theorem normalizePermissions_never_grants_provision
    (requested holder granted : List Permission)
    (hOk : normalizePermissions requested holder = .ok granted) :
    Permission.provision ∉ granted := by
  unfold normalizePermissions at hOk
  split at hOk
  · cases hOk
  · split at hOk
    · cases hOk
    · split at hOk
      · cases hOk
      · split at hOk
        · cases hOk
        · injection hOk with hEq
          rw [← hEq]
          unfold canonicalGrantable grantablePermissions
          intro hMem
          rw [List.mem_filter] at hMem
          have hIn := hMem.1
          simp at hIn

/-- Theorem 3: No agent token (hosted or local) can ever hold `.provision`. -/
theorem effectiveAccess_agent_never_holds_provision (ctx : AuthContext) (access : EffectiveAccess)
    (hOk : effectiveAccess ctx = .ok access)
    (hTok : access.kind = .token) :
    Permission.provision ∉ access.permissions := by
  rcases ctx with ⟨tb, bp, ret, ro, cred⟩
  unfold effectiveAccess at hOk
  cases cred with
  | none req =>
    cases req <;> simp at hOk
    rw [← hOk] at hTok; cases hTok
  | invalid => simp at hOk
  | ownerKey m e =>
    cases m <;> simp at hOk
    rw [← hOk] at hTok; cases hTok
  | member r tbid =>
    dsimp only at hOk
    split at hOk; · cases hOk
    split at hOk; · cases hOk
    cases r with
    | none => cases hOk
    | some role =>
      cases ro <;> simp at hOk <;> (rw [← hOk] at hTok; cases hTok)
  | hostedAgent r scopes tbid =>
    dsimp only at hOk
    split at hOk; · cases hOk
    split at hOk; · cases hOk
    cases r with
    | none => cases hOk
    | some role =>
      cases ro <;> simp at hOk <;>
      · rw [← hOk]
        intro hMem
        rw [List.mem_filter] at hMem
        simp at hMem
  | localToken scopes status =>
    cases status with
    | revoked => simp at hOk
    | expired => simp at hOk
    | active =>
      simp only [Except.ok.injEq] at hOk
      rw [← hOk]
      intro hMem
      rw [mem_intersectPerms, mem_intersectPerms] at hMem
      have hG := hMem.2.2
      unfold grantablePermissions at hG
      simp at hG
  | pluginToken pid status =>
    cases status with
    | revoked => simp at hOk
    | expired => simp at hOk
    | active =>
      cases ro <;> simp at hOk <;> (rw [← hOk] at hTok; cases hTok)
  | service =>
    simp only [Except.ok.injEq] at hOk
    rw [← hOk] at hTok; cases hTok

/-- Theorem 4: Hosted agent permissions are always bounded by both the user's current role AND token scopes. -/
theorem effectiveAccess_agent_attenuated_by_role (ctx : AuthContext) (role : WorkspaceRole)
    (scopes : List Permission) (tokenBookId : String) (access : EffectiveAccess) (p : Permission)
    (hCred : ctx.credential = .hostedAgent (some role) scopes tokenBookId)
    (hOk : effectiveAccess ctx = .ok access)
    (hMem : p ∈ access.permissions) :
    p ∈ rolePermissions role ∧ p ∈ ctx.basePermissions ∧ p ∈ scopes ∧ p ≠ .provision := by
  rcases ctx with ⟨tb, bp, ret, ro, cred⟩
  dsimp only at hCred
  subst hCred
  unfold effectiveAccess at hOk
  dsimp only at hOk
  split at hOk; · cases hOk
  split at hOk; · cases hOk
  cases ro with
  | true =>
    simp only [↓reduceIte, Except.ok.injEq] at hOk
    rw [← hOk] at hMem
    rw [List.mem_filter] at hMem
    rcases hMem with ⟨hIn, hMask⟩
    rw [mem_intersectPerms, mem_intersectPerms] at hIn
    simp [Bool.and_eq_true] at hMask
    exact ⟨hIn.1.1, hIn.1.2, hMask.2, hMask.1⟩
  | false =>
    simp only [Bool.false_eq_true, ↓reduceIte, Except.ok.injEq] at hOk
    rw [← hOk] at hMem
    rw [List.mem_filter] at hMem
    rcases hMem with ⟨hIn, hMask⟩
    rw [mem_intersectPerms] at hIn
    simp [Bool.and_eq_true] at hMask
    exact ⟨hIn.1, hIn.2, hMask.2, hMask.1⟩

/-- Theorem 5: Cross-workspace book isolation — mismatched token bookId always denies with `book_scope_mismatch`. -/
theorem workspace_book_isolation_member (ctx : AuthContext) (role : Option WorkspaceRole)
    (tokenBookId : String) (route : RouteKind)
    (hCred : ctx.credential = .member role tokenBookId)
    (hNe : tokenBookId ≠ ctx.targetBookId) :
    authorize ctx route = denyVerdict "book_scope_mismatch" := by
  unfold authorize effectiveAccess
  rw [hCred]
  simp [hNe]

theorem workspace_book_isolation_agent (ctx : AuthContext) (role : Option WorkspaceRole)
    (scopes : List Permission) (tokenBookId : String) (route : RouteKind)
    (hCred : ctx.credential = .hostedAgent role scopes tokenBookId)
    (hNe : tokenBookId ≠ ctx.targetBookId) :
    authorize ctx route = denyVerdict "book_scope_mismatch" := by
  unfold authorize effectiveAccess
  rw [hCred]
  simp [hNe]

/-- Theorem 6: On a read-only workspace, every writing operation (except `export.create`) is denied for members, agents, and plugins. -/
theorem read_only_forbids_all_non_export_writes (ctx : AuthContext)
    (name : String) (opPerm : Permission) (bodyBookId : String)
    (commitPerm : Option Permission) (addsAccounts : Bool) (targetPluginId : Option String)
    (hRo : ctx.bookReadOnly = true)
    (hNotExport : name ≠ "export.create")
    (hSubject :
      (∃ r tb, ctx.credential = .member r tb) ∨
      (∃ r s tb, ctx.credential = .hostedAgent r s tb) ∨
      (∃ pid st, ctx.credential = .pluginToken pid st)) :
    (authorize ctx (.operation name opPerm true bodyBookId commitPerm addsAccounts targetPluginId)).decision = .deny := by
  rw [authorize_decision_eq_bool]
  unfold authorizeBool
  have hNotRoOp : isReadOnlyAllowedOp name opPerm true = false := by
    unfold isReadOnlyAllowedOp; simp [hNotExport]
  rcases ctx with ⟨tb, bp, ret, ro, cred⟩
  dsimp only at hRo hSubject
  subst hRo
  rcases hSubject with ⟨r, tbid, hC⟩ | ⟨r, s, tbid, hC⟩ | ⟨pid, st, hC⟩
  · subst hC
    unfold effectiveAccess; dsimp only
    by_cases hM : tbid = tb
    · subst hM; cases ret with
      | true => simp
      | false =>
        cases r with
        | none => simp
        | some role => simp [opInAllowedOps, hNotRoOp]
    · simp [hM]
  · subst hC
    unfold effectiveAccess; dsimp only
    by_cases hM : tbid = tb
    · subst hM; cases ret with
      | true => simp
      | false =>
        cases r with
        | none => simp
        | some role => simp [opInAllowedOps, hNotRoOp]
    · simp [hM]
  · subst hC
    unfold effectiveAccess; dsimp only
    cases st with
    | revoked => simp
    | expired => simp
    | active => simp [opInAllowedOps]

/-- Theorem 7: A retired book denies every member and hosted agent on every route with `book_retired`. -/
theorem retired_book_denies_members_and_agents (ctx : AuthContext) (route : RouteKind)
    (hRet : ctx.bookRetired = true)
    (hSub : (∃ r, ctx.credential = .member r ctx.targetBookId) ∨
            (∃ r s, ctx.credential = .hostedAgent r s ctx.targetBookId)) :
    authorize ctx route = denyVerdict "book_retired" := by
  unfold authorize effectiveAccess
  rcases hSub with ⟨r, hC⟩ | ⟨r, s, hC⟩ <;> simp [hC, hRet]

/-- Theorem 8: Revoked or expired tokens are always denied, and `revoked` takes precedence over `expired`. -/
theorem revoked_beats_expired (expiresAtMs nowMs : Int) :
    tokenStatusOf true expiresAtMs nowMs = .revoked := rfl

theorem revoked_or_expired_token_denied (ctx : AuthContext) (route : RouteKind)
    (hBad : (∃ s, ctx.credential = .localToken s .revoked) ∨
            (∃ s, ctx.credential = .localToken s .expired) ∨
            (∃ pid, ctx.credential = .pluginToken pid .revoked) ∨
            (∃ pid, ctx.credential = .pluginToken pid .expired)) :
    (authorize ctx route).decision = .deny := by
  unfold authorize effectiveAccess
  rcases hBad with ⟨s, hC⟩ | ⟨s, hC⟩ | ⟨pid, hC⟩ | ⟨pid, hC⟩ <;> simp [hC, denyVerdict]

/-- Theorem 9: Plugin token confinement — plugins can never call operations outside `pluginOperations`. -/
theorem plugin_confinement_ops (ctx : AuthContext) (pid : String) (status : TokenStatus)
    (name : String) (opPerm : Permission) (writes : Bool) (bodyBookId : String)
    (commitPerm : Option Permission) (addsAccounts : Bool) (targetPluginId : Option String)
    (hCred : ctx.credential = .pluginToken pid status)
    (hNotPluginOp : name ≠ "plugins.status" ∧ name ≠ "plugins.push") :
    (authorize ctx (.operation name opPerm writes bodyBookId commitPerm addsAccounts targetPluginId)).decision = .deny := by
  rw [authorize_decision_eq_bool]
  unfold authorizeBool effectiveAccess
  rw [hCred]
  have hNotIn : name ∉ pluginOperations := by
    unfold pluginOperations; simp [hNotPluginOp.1, hNotPluginOp.2]
  cases status with
  | revoked => simp
  | expired => simp
  | active =>
    cases ctx.bookReadOnly <;> simp [hNotIn]

/-- Theorem 10: Service confinement — service credentials cannot call operations outside `serviceOperations`. -/
theorem service_confinement_ops (ctx : AuthContext)
    (name : String) (opPerm : Permission) (writes : Bool) (bodyBookId : String)
    (commitPerm : Option Permission) (addsAccounts : Bool) (targetPluginId : Option String)
    (hCred : ctx.credential = .service)
    (hNotSvc : name ∉ serviceOperations) :
    (authorize ctx (.operation name opPerm writes bodyBookId commitPerm addsAccounts targetPluginId)).decision = .deny := by
  rw [authorize_decision_eq_bool]
  unfold authorizeBool effectiveAccess
  rw [hCred]
  have hOp : opInAllowedOps
      { kind := .service
        permissions := intersectPerms [.read, .provision, .draft] ctx.basePermissions
        allowedOps := some serviceOperations
        readOnlyHeld := none
        pluginId := none
        hasExplicitHeader := true } name opPerm writes = false := by
    change serviceOperations.contains name = false
    simp [hNotSvc]
  simp [hOp]

/-- Theorem 11: Control-plane-only operations are forbidden to every non-service principal. -/
theorem control_plane_ops_require_service (ctx : AuthContext)
    (name : String) (opPerm : Permission) (writes : Bool) (bodyBookId : String)
    (commitPerm : Option Permission) (addsAccounts : Bool) (targetPluginId : Option String)
    (hCp : name ∈ controlPlaneOnlyOps)
    (hNotSvc : ctx.credential ≠ .service) :
    (authorize ctx (.operation name opPerm writes bodyBookId commitPerm addsAccounts targetPluginId)).decision = .deny := by
  have hNotCommit : (name == "operations.commit") = false := by
    cases h : (name == "operations.commit")
    · rfl
    · have hEq : name = "operations.commit" := of_decide_eq_true h
      subst hEq; simp [controlPlaneOnlyOps] at hCp
  rw [authorize_decision_eq_bool]
  unfold authorizeBool
  cases hAcc : effectiveAccess ctx with
  | error _ => rfl
  | ok a =>
    have hKindNotSvc : a.kind ≠ .service := by
      rcases ctx with ⟨tb, bp, ret, ro, cred⟩
      dsimp only at hNotSvc
      unfold effectiveAccess at hAcc
      cases cred with
      | service => exact absurd rfl hNotSvc
      | none req =>
        cases req <;> simp at hAcc; rw [← hAcc]; simp
      | invalid => simp at hAcc
      | ownerKey m e =>
        cases m <;> simp at hAcc; rw [← hAcc]; simp
      | member r tbid =>
        dsimp only at hAcc
        split at hAcc; · cases hAcc
        split at hAcc; · cases hAcc
        cases r with
        | none => cases hAcc
        | some role => cases ro <;> simp at hAcc <;> (rw [← hAcc]; simp)
      | hostedAgent r s tbid =>
        dsimp only at hAcc
        split at hAcc; · cases hAcc
        split at hAcc; · cases hAcc
        cases r with
        | none => cases hAcc
        | some role => cases ro <;> simp at hAcc <;> (rw [← hAcc]; simp)
      | localToken s st =>
        cases st <;> simp at hAcc; rw [← hAcc]; simp
      | pluginToken pid st =>
        cases st <;> try (simp at hAcc)
        cases ro <;> simp at hAcc <;> (rw [← hAcc]; simp)
    have hGuard : checkHandlerGuard a name addsAccounts targetPluginId = some "service_only" := by
      unfold checkHandlerGuard
      simp [hCp, hKindNotSvc]
    simp [hNotCommit, hGuard]

/-- Theorem 12: Control-plane role hierarchy, owner protection, and billing read-only invariants. -/
theorem admin_cannot_manage_owner_or_admin (target : WorkspaceRole)
    (hHigh : target = .owner ∨ target = .admin) :
    mayManage .admin target = false := by
  rcases hHigh with rfl | rfl <;> rfl

theorem last_owner_cannot_be_demoted (actor newRole : WorkspaceRole) (isReady isBilling : Bool)
    (hDemote : newRole ≠ .owner) :
    canChangeRole actor .owner newRole isReady true isBilling = false := by
  unfold canChangeRole
  cases newRole with
  | owner => exact absurd rfl hDemote
  | admin | accountant | member => simp

theorem billing_owner_cannot_be_removed (actor target : WorkspaceRole) (isSelf isDeleting isLast : Bool) :
    canRemoveMember actor target isSelf isDeleting isLast true = false := by
  unfold canRemoveMember
  simp

theorem complimentary_always_writable (facts : BillingFacts) (nowMs : Int)
    (hComp : facts.complimentary = true) :
    isWritableBillingState (billingStateOf facts nowMs) = true := by
  unfold isWritableBillingState billingStateOf
  simp [hComp]

theorem unpaid_or_paused_subscription_is_read_only (facts : BillingFacts) (nowMs : Int)
    (hNotComp : facts.complimentary = false)
    (hSub : facts.hasSubscription = true)
    (hStatus : facts.subscriptionStatus = some "unpaid" ∨ facts.subscriptionStatus = some "paused") :
    billingStateOf facts nowMs = .read_only := by
  unfold billingStateOf
  rcases hStatus with h | h <;> simp [hNotComp, hSub, h]

end Rastrata.Auth.Policy
