// The saved ID is only a preference: it must match a membership just read from the database.
export function chooseMembership(memberships, savedOrgId) {
  if (memberships.length === 1) return memberships[0];
  return memberships.find(m => m.organization_id === savedOrgId) ?? null;
}
