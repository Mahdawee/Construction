-- Three levels of access, not four.
--
-- «محاسب» is gone from the office's list of roles: the super admin owns the installation, the
-- project manager keeps the books of his projects, and «ناظر» — the owner or the chairman — reads
-- everything and writes nothing. The check constraint on `users.role` still allowed a fourth value,
-- so a form could offer a role no screen, no menu and no permission ever looked for.
--
-- The replacement list is written out rather than derived, so this file says the three roles in the
-- same words as `shared/catalog.ts`. If a row did hold the removed role, it moved to `viewer` before
-- the constraint tightened: reading is what a leftover account can safely do, and the administrator
-- re-assigns it from the user page.

UPDATE users SET role = 'viewer' WHERE role NOT IN ('super_admin', 'project_manager', 'viewer');

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;

ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('super_admin', 'project_manager', 'viewer'));

COMMENT ON COLUMN users.role IS
  'super_admin | project_manager | viewer. There is deliberately no accountant role.';
