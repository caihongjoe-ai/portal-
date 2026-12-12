// Shared access settings used by login.html and dashboard.js.
// NOTE: anything in browser JavaScript can be read by anyone who opens the page source.
// The access code only controls who may REQUEST an account. Real access is granted only when the CEO
// approves the account and sets its role in Firestore (see firestore.rules).

export const SIGNUP_CODE = "586628";

// Roles that may enter the dashboard. "pending" and "disabled" are blocked.
export const APP_ROLES = ["ceo", "co_founder", "management", "admin", "employee"];

// Team members log in with a plain ID; Firebase Auth still needs an email, so the ID is mapped to this domain.
export const LOGIN_DOMAIN = "portal.local";

export const toLoginEmail = (value) => {
  const v = String(value || "").trim();
  return v.includes("@") ? v : `${v}@${LOGIN_DOMAIN}`;
};
