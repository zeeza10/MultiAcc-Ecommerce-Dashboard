-- These unique indexes let tenant-scoped child tables enforce that referenced
-- supplier and 3PL client rows belong to the same organization.
-- The leading id is already a primary key; adding organization_id makes the
-- tenant boundary explicit for composite foreign keys without changing data.
CREATE UNIQUE INDEX IF NOT EXISTS suppliers_id_organization_id_uidx
  ON public.suppliers(id, organization_id);
CREATE UNIQUE INDEX IF NOT EXISTS clients_3pl_id_organization_id_uidx
  ON public.clients_3pl(id, organization_id);
