/-
  Oracle bridge for `Rastrata.Auth.Policy`, enabling Cedar-style differential randomized testing
  (DRT) between the formally verified Lean 4 authorization model and the real TypeScript
  implementations in `packages/application` and `apps/control-worker`.
-/
import Rastrata.Auth.Policy
import Oracle.Dispatch

namespace Oracle.Auth

open Rastrata.Auth.Cedar
open Rastrata.Auth.Policy
open Oracle

private def getField (j : Lean.Json) (k : String) : Except String Lean.Json :=
  j.getObjVal? k

private def reqField {α : Type} [FromOracleJson α] (j : Lean.Json) (k : String) : Except String α := do
  let v ← getField j k
  FromOracleJson.fromOracleJson v

private def optField {α : Type} [FromOracleJson α] (j : Lean.Json) (k : String) : Except String (Option α) :=
  match j.getObjVal? k with
  | .error _ => .ok none
  | .ok v =>
    if v.isNull then .ok none
    else some <$> FromOracleJson.fromOracleJson v

instance : ToOracleError String where
  toErrorCode s := s

instance : FromOracleJson Permission where
  fromOracleJson j := do
    match ← j.getStr? with
    | "read" => .ok .read
    | "draft" => .ok .draft
    | "post" => .ok .post
    | "configure" => .ok .configure
    | "correct" => .ok .correct
    | "close" => .ok .close
    | "provision" => .ok .provision
    | s => .error s!"unknown Permission: {s}"

instance : ToOracleJson Permission where
  toOracleJson
    | .read => .str "read"
    | .draft => .str "draft"
    | .post => .str "post"
    | .configure => .str "configure"
    | .correct => .str "correct"
    | .close => .str "close"
    | .provision => .str "provision"

instance : FromOracleJson WorkspaceRole where
  fromOracleJson j := do
    match ← j.getStr? with
    | "owner" => .ok .owner
    | "admin" => .ok .admin
    | "accountant" => .ok .accountant
    | "member" => .ok .member
    | s => .error s!"unknown WorkspaceRole: {s}"

instance : ToOracleJson WorkspaceRole where
  toOracleJson
    | .owner => .str "owner"
    | .admin => .str "admin"
    | .accountant => .str "accountant"
    | .member => .str "member"

instance : FromOracleJson TokenStatus where
  fromOracleJson j := do
    match ← j.getStr? with
    | "active" => .ok .active
    | "revoked" => .ok .revoked
    | "expired" => .ok .expired
    | s => .error s!"unknown TokenStatus: {s}"

instance : ToOracleJson TokenStatus where
  toOracleJson
    | .active => .str "active"
    | .revoked => .str "revoked"
    | .expired => .str "expired"

instance : ToOracleJson PrincipalKind where
  toOracleJson
    | .owner => .str "owner"
    | .member => .str "member"
    | .token => .str "token"
    | .plugin => .str "plugin"
    | .service => .str "service"

instance : ToOracleJson Decision where
  toOracleJson
    | .allow => .str "allow"
    | .deny => .str "deny"

instance : ToOracleJson BillingState where
  toOracleJson
    | .complimentary => .str "complimentary"
    | .active => .str "active"
    | .past_due => .str "past_due"
    | .trialing => .str "trialing"
    | .read_only => .str "read_only"

instance : FromOracleJson Credential where
  fromOracleJson j := do
    let kind : String ← reqField j "kind"
    match kind with
    | "none" =>
      let req : Bool ← reqField j "ownerKeyRequired"
      .ok (.none req)
    | "invalid" => .ok .invalid
    | "ownerKey" =>
      let keyValid : Bool ← reqField j "keyValid"
      let explicit : Bool ← reqField j "hasExplicitHeader"
      .ok (.ownerKey keyValid explicit)
    | "member" =>
      let role : Option WorkspaceRole ← optField j "role"
      let tokenBookId : String ← reqField j "tokenBookId"
      .ok (.member role tokenBookId)
    | "hostedAgent" =>
      let role : Option WorkspaceRole ← optField j "role"
      let scopes : List Permission ← reqField j "scopes"
      let tokenBookId : String ← reqField j "tokenBookId"
      .ok (.hostedAgent role scopes tokenBookId)
    | "localToken" =>
      let scopes : List Permission ← reqField j "scopes"
      let status : TokenStatus ← reqField j "status"
      .ok (.localToken scopes status)
    | "pluginToken" =>
      let pid : String ← reqField j "pluginId"
      let status : TokenStatus ← reqField j "status"
      .ok (.pluginToken pid status)
    | "service" => .ok .service
    | s => .error s!"unknown Credential kind: {s}"

instance : FromOracleJson AuthContext where
  fromOracleJson j := do
    let targetBookId : String ← reqField j "targetBookId"
    let basePermissions : List Permission ← reqField j "basePermissions"
    let bookRetired : Bool ← reqField j "bookRetired"
    let bookReadOnly : Bool ← reqField j "bookReadOnly"
    let credential : Credential ← reqField j "credential"
    .ok { targetBookId, basePermissions, bookRetired, bookReadOnly, credential }

instance : FromOracleJson RouteKind where
  fromOracleJson j := do
    let kind : String ← reqField j "kind"
    match kind with
    | "operation" =>
      let name : String ← reqField j "name"
      let opPerm : Permission ← reqField j "opPerm"
      let writes : Bool ← reqField j "writes"
      let bodyBookId : String ← reqField j "bodyBookId"
      let commitPerm : Option Permission ← optField j "commitPerm"
      let addsAccounts : Bool ← optField j "addsAccounts" |>.map (·.getD false)
      let targetPluginId : Option String ← optField j "targetPluginId"
      .ok (.operation name opPerm writes bodyBookId commitPerm addsAccounts targetPluginId)
    | "upload" =>
      let uploadFor : Option String ← optField j "uploadFor"
      .ok (.upload uploadFor)
    | "exportDownload" => .ok .exportDownload
    | "evidenceDownload" => .ok .evidenceDownload
    | "legacy" => .ok .legacy
    | "schema" => .ok .schema
    | "credentialed" => .ok .credentialed
    | s => .error s!"unknown RouteKind: {s}"

instance : ToOracleJson EffectiveAccess where
  toOracleJson a :=
    Lean.Json.mkObj
      [ ("kind", ToOracleJson.toOracleJson a.kind)
      , ("permissions", ToOracleJson.toOracleJson a.permissions)
      , ("allowedOps", ToOracleJson.toOracleJson a.allowedOps)
      , ("readOnlyHeld", ToOracleJson.toOracleJson a.readOnlyHeld)
      , ("pluginId", ToOracleJson.toOracleJson a.pluginId)
      , ("hasExplicitHeader", ToOracleJson.toOracleJson a.hasExplicitHeader)
      ]

instance : ToOracleJson AuthVerdict where
  toOracleJson v :=
    Lean.Json.mkObj
      [ ("decision", ToOracleJson.toOracleJson v.decision)
      , ("code", ToOracleJson.toOracleJson v.code)
      ]

instance : FromOracleJson BillingFacts where
  fromOracleJson j := do
    let complimentary : Bool ← reqField j "complimentary"
    let hasSubscription : Bool ← reqField j "hasSubscription"
    let subscriptionStatus : Option String ← optField j "subscriptionStatus"
    let trialEndsAtMs : Int ← reqField j "trialEndsAtMs"
    .ok { complimentary, hasSubscription, subscriptionStatus, trialEndsAtMs }

private structure CanChangeRoleInput where
  actor : WorkspaceRole
  targetRole : WorkspaceRole
  newRole : WorkspaceRole
  isReady : Bool
  isLastOwner : Bool
  isBillingOwner : Bool

instance : FromOracleJson CanChangeRoleInput where
  fromOracleJson j := do
    .ok
      { actor := ← reqField j "actor"
      , targetRole := ← reqField j "targetRole"
      , newRole := ← reqField j "newRole"
      , isReady := ← reqField j "isReady"
      , isLastOwner := ← reqField j "isLastOwner"
      , isBillingOwner := ← reqField j "isBillingOwner"
      }

private structure CanRemoveMemberInput where
  actor : WorkspaceRole
  targetRole : WorkspaceRole
  isSelf : Bool
  isDeleting : Bool
  isLastOwner : Bool
  isBillingOwner : Bool

instance : FromOracleJson CanRemoveMemberInput where
  fromOracleJson j := do
    .ok
      { actor := ← reqField j "actor"
      , targetRole := ← reqField j "targetRole"
      , isSelf := ← reqField j "isSelf"
      , isDeleting := ← reqField j "isDeleting"
      , isLastOwner := ← reqField j "isLastOwner"
      , isBillingOwner := ← reqField j "isBillingOwner"
      }

private def evalAuthorize : Handler := fn2 authorize
private def evalNormalize : Handler := fn2 normalizePermissions
private def evalBilling : Handler := fn2 billingStateOf

def authEntries : List (String × Handler) :=
  [ ("auth.authorize", evalAuthorize)
  , ("auth.authorize.each", each evalAuthorize)
  , ("auth.effectiveAccess", fn1 effectiveAccess)
  , ("auth.normalizePermissions", evalNormalize)
  , ("auth.normalizePermissions.each", each evalNormalize)
  , ("auth.tokenStatusOf", fn3 tokenStatusOf)
  , ("auth.rolePermissions", fn1 rolePermissions)
  , ("auth.mayManage", fn2 mayManage)
  , ("auth.canInvite", fn2 canInvite)
  , ("auth.canChangeRole", fn1 fun (i : CanChangeRoleInput) =>
      canChangeRole i.actor i.targetRole i.newRole i.isReady i.isLastOwner i.isBillingOwner)
  , ("auth.canRemoveMember", fn1 fun (i : CanRemoveMemberInput) =>
      canRemoveMember i.actor i.targetRole i.isSelf i.isDeleting i.isLastOwner i.isBillingOwner)
  , ("auth.canRevokeAgentKey", fn3 canRevokeAgentKey)
  , ("auth.billingStateOf", evalBilling)
  , ("auth.billingStateOf.each", each evalBilling)
  ]

end Oracle.Auth
