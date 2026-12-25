-- Migration: Super Admin Tenant Settings, Appearance & Staff Invitations
-- Additive and idempotent: safe on both clean and already-pushed databases.

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS default_invoice_notes text,
  ADD COLUMN IF NOT EXISTS settings_version integer NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS tenant_appearance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  brand_name text,
  primary_color text NOT NULL DEFAULT 'forest',
  secondary_color text NOT NULL DEFAULT '#d9f27a',
  theme text NOT NULL DEFAULT 'light',
  density text NOT NULL DEFAULT 'comfortable',
  sidebar_collapsed boolean NOT NULL DEFAULT false,
  product_view text NOT NULL DEFAULT 'grid',
  default_landing_page text NOT NULL DEFAULT 'dashboard',
  invoice_template text NOT NULL DEFAULT 'standard',
  receipt_template text NOT NULL DEFAULT 'thermal_80mm',
  receipt_header text,
  receipt_footer text,
  show_logo_on_invoice boolean NOT NULL DEFAULT true,
  show_logo_on_receipt boolean NOT NULL DEFAULT true,
  logo_data_url text,
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id),
  CONSTRAINT tenant_appearance_theme_ck CHECK (theme IN ('light','dark','system')),
  CONSTRAINT tenant_appearance_density_ck CHECK (density IN ('comfortable','compact')),
  CONSTRAINT tenant_appearance_color_ck CHECK (primary_color IN ('forest','indigo','ocean','slate'))
);

CREATE UNIQUE INDEX IF NOT EXISTS tenant_appearance_tenant_uq
  ON tenant_appearance (tenant_id);

CREATE TABLE IF NOT EXISTS staff_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email text NOT NULL,
  role_id uuid NOT NULL REFERENCES roles(id),
  token_hash text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  expires_at timestamptz NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  accepted_by uuid REFERENCES users(id),
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_invitations_status_ck CHECK (status IN ('pending','accepted','cancelled'))
);

CREATE UNIQUE INDEX IF NOT EXISTS staff_invitations_token_uq
  ON staff_invitations (token_hash);

CREATE INDEX IF NOT EXISTS staff_invitations_tenant_idx
  ON staff_invitations (tenant_id, status);
