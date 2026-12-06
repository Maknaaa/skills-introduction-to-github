-- EIS SolarGuard O&M Platform – PostgreSQL schema (idempotent)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SEQUENCE IF NOT EXISTS change_seq;   -- global sync cursor
CREATE SEQUENCE IF NOT EXISTS ticket_no;

-- bumps seq + updated_at on every write; used by the sync pull
CREATE OR REPLACE FUNCTION bump_seq() RETURNS trigger AS $$
BEGIN NEW.seq := nextval('change_seq'); NEW.updated_at := now(); RETURN NEW; END $$ LANGUAGE plpgsql;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE NOT NULL,
  name text NOT NULL,
  phone text,
  role text NOT NULL CHECK (role IN ('technician','storekeeper','manager','admin','unicef')),
  password_hash text NOT NULL,
  language text NOT NULL DEFAULT 'en' CHECK (language IN ('en','ar')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  seq bigint NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  state text NOT NULL,
  asset_powered text,
  system_size text,
  kwp numeric,
  battery_kwh numeric,
  inverter_kw numeric,
  lat numeric, lng numeric,
  criticality text NOT NULL DEFAULT 'standard' CHECK (criticality IN ('standard','critical')),
  focal_point_name text, focal_point_phone text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  seq bigint NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS equipment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('pv_array','inverter','battery','charge_controller','monitoring','protection','other')),
  system_type text NOT NULL DEFAULT 'hybrid' CHECK (system_type IN ('hybrid','offgrid','gridtie')),
  make text, model text, serial text, rating text,
  installed_on date,
  status text NOT NULL DEFAULT 'operational' CHECK (status IN ('operational','degraded','fault','offline')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  seq bigint NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text UNIQUE NOT NULL DEFAULT ('WO-' || lpad(nextval('ticket_no')::text, 5, '0')),
  site_id uuid NOT NULL REFERENCES sites(id),
  equipment_id uuid REFERENCES equipment(id),
  type text NOT NULL DEFAULT 'corrective' CHECK (type IN ('corrective','preventive')),
  title text NOT NULL,
  description text,
  priority text NOT NULL CHECK (priority IN ('critical','high','medium','low')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','assigned','in_progress','closed')),
  reported_by uuid REFERENCES users(id),
  assigned_to uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  due_at timestamptz NOT NULL,
  first_response_at timestamptz,
  closed_at timestamptz,
  root_cause_category text CHECK (root_cause_category IN ('equipment_failure','wear','environmental','installation','load_growth','operator_error','grid_generator','unknown')),
  root_cause text, corrective_action text, recommendations text,
  client_updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  seq bigint NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS tickets_status_idx ON tickets(status, priority);
CREATE INDEX IF NOT EXISTS tickets_site_idx ON tickets(site_id);

CREATE TABLE IF NOT EXISTS ticket_events (            -- append-only audit trail
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id),
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  seq bigint NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS checklist_templates (      -- dynamic forms per system type
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  system_type text NOT NULL,
  name text NOT NULL,
  items jsonb NOT NULL,   -- [{label, label_ar, kind: check|number|text, unit?}]
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  seq bigint NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS preventive_checklists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES sites(id),
  template_id uuid REFERENCES checklist_templates(id),
  scheduled_for date NOT NULL,
  window_end date NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','in_progress','completed','missed')),
  technician_id uuid REFERENCES users(id),
  completed_at timestamptz,
  focal_point_name text,
  notes text,
  client_updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  seq bigint NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS checklist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  checklist_id uuid NOT NULL REFERENCES preventive_checklists(id) ON DELETE CASCADE,
  position int NOT NULL,
  label text NOT NULL,
  kind text NOT NULL DEFAULT 'check' CHECK (kind IN ('check','number','text')),
  value text,
  passed boolean,
  comment text,
  client_updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  seq bigint NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS spare_parts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku text UNIQUE NOT NULL,
  name text NOT NULL,
  category text NOT NULL,
  spec text,
  unit text NOT NULL DEFAULT 'No',
  qty numeric NOT NULL DEFAULT 0 CHECK (qty >= 0),
  min_qty numeric NOT NULL DEFAULT 1,
  unit_price numeric,
  updated_at timestamptz NOT NULL DEFAULT now(),
  seq bigint NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS spare_part_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part_id uuid NOT NULL REFERENCES spare_parts(id),
  ticket_id uuid REFERENCES tickets(id),
  site_id uuid REFERENCES sites(id),
  requested_by uuid REFERENCES users(id),
  qty numeric NOT NULL CHECK (qty > 0),
  justification text NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','manager_approved','unicef_approved','issued','rejected')),
  stock_ok boolean NOT NULL DEFAULT true,
  manager_id uuid REFERENCES users(id), manager_note text, manager_at timestamptz,
  unicef_id uuid REFERENCES users(id), unicef_note text, unicef_at timestamptz,
  issued_by uuid REFERENCES users(id), issued_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  client_updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  seq bigint NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS stock_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part_id uuid NOT NULL REFERENCES spare_parts(id),
  type text NOT NULL CHECK (type IN ('in','out','adjust')),
  qty numeric NOT NULL,
  ticket_id uuid REFERENCES tickets(id),
  request_id uuid REFERENCES spare_part_requests(id),
  user_id uuid REFERENCES users(id),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS media_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid REFERENCES tickets(id) ON DELETE CASCADE,
  checklist_id uuid REFERENCES preventive_checklists(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('photo','video','signature')),
  mime text, size bigint,
  storage_key text,                 -- null until binary uploaded
  lat numeric, lng numeric,         -- geo-tag captured on device
  taken_at timestamptz NOT NULL,    -- device timestamp
  user_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  seq bigint NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES sites(id),
  equipment_id uuid REFERENCES equipment(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  energy_kwh numeric, soc_pct numeric CHECK (soc_pct BETWEEN 0 AND 100), soh_pct numeric CHECK (soh_pct BETWEEN 0 AND 100),
  pv_power_kw numeric, load_kw numeric,
  alarms text[] NOT NULL DEFAULT '{}',
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','api')),
  user_id uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  seq bigint NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS readings_site_idx ON readings(site_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN ('monthly','incident','kpi','stock')),
  period text,
  title text NOT NULL,
  format text NOT NULL,
  params jsonb NOT NULL DEFAULT '{}',
  generated_by uuid REFERENCES users(id),
  generated_at timestamptz NOT NULL DEFAULT now(),
  due_at timestamptz
);

CREATE TABLE IF NOT EXISTS audit_log (
  id bigserial PRIMARY KEY,
  user_id uuid, action text NOT NULL, entity text, entity_id text,
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users','sites','equipment','tickets','ticket_events','checklist_templates',
    'preventive_checklists','checklist_items','spare_parts','spare_part_requests','media_attachments','readings']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I_seq ON %I', t, t);
    EXECUTE format('CREATE TRIGGER %I_seq BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION bump_seq()', t, t);
  END LOOP;
END $$;
