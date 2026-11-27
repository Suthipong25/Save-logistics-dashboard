-- =============================================================================
-- SAVE LOGISTICS (THAILAND) CO., LTD. — POSTGRESQL SCHEMA
-- บริษัท เซฟ โลจิสติคส์ (ประเทศไทย) จำกัด (เลขทะเบียนนิติบุคคล 0105566066452)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.jobs (
    id TEXT PRIMARY KEY,
    job_no TEXT NOT NULL,
    service TEXT NOT NULL,
    service_label TEXT,
    status TEXT NOT NULL,
    status_detail TEXT,
    status_raw TEXT,
    customer TEXT,
    consignee TEXT,
    bl TEXT,
    mbl TEXT,
    hbl TEXT,
    join_no TEXT,
    update_status TEXT,
    etd DATE,
    eta DATE,
    job_date DATE,
    month TEXT,
    year INTEGER,
    draft_customs BOOLEAN DEFAULT FALSE,
    advance_doc BOOLEAN DEFAULT FALSE,
    do_released BOOLEAN DEFAULT FALSE,
    customs_filed BOOLEAN DEFAULT FALSE,
    cleared BOOLEAN DEFAULT FALSE,
    draft_date DATE,
    customs_date DATE,
    do_date DATE,
    clear_date DATE,
    advance_date DATE,
    remark TEXT,
    source_sheet TEXT,
    source_row INTEGER,
    running_no INTEGER,
    version INTEGER DEFAULT 1,
    next_action TEXT,
    age_days INTEGER,
    flags JSONB DEFAULT '[]'::jsonb,
    invoice_no TEXT,
    declaration_no TEXT,
    container_type TEXT,
    gross_weight NUMERIC,
    cbm NUMERIC,
    commodity TEXT,
    cs_name TEXT,
    data_source TEXT,
    carrier TEXT,
    vessel TEXT,
    feeder TEXT,
    flight_no TEXT,
    flight_time TEXT,
    liner_booking TEXT,
    pol TEXT,
    pod TEXT,
    place_of_delivery TEXT,
    loading_date DATE,
    terminal TEXT,
    shed TEXT,
    depo_port TEXT,
    submit_date DATE,
    reference_no TEXT,
    declaration_type TEXT,
    shipping_type TEXT,
    packages TEXT,
    o109 TEXT,
    o209 TEXT,
    o309 TEXT,
    o409 TEXT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- Auto-add extended columns for existing databases
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS carrier TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS vessel TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS feeder TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS flight_no TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS flight_time TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS liner_booking TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS pol TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS pod TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS place_of_delivery TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS loading_date DATE;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS terminal TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS shed TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS depo_port TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS submit_date DATE;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS reference_no TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS declaration_type TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS shipping_type TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS packages TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS o109 TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS o209 TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS o309 TEXT;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS o409 TEXT;

CREATE INDEX IF NOT EXISTS idx_jobs_job_no ON public.jobs(job_no);
CREATE INDEX IF NOT EXISTS idx_jobs_service ON public.jobs(service);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON public.jobs(status);
CREATE INDEX IF NOT EXISTS idx_jobs_month ON public.jobs(month);
CREATE INDEX IF NOT EXISTS idx_jobs_customer ON public.jobs(customer);

CREATE TABLE IF NOT EXISTS public.job_history (
    id SERIAL PRIMARY KEY,
    job_no TEXT NOT NULL,
    field_name TEXT NOT NULL,
    old_value TEXT,
    new_value TEXT,
    source_file TEXT,
    changed_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_history_job_no ON public.job_history(job_no);
CREATE INDEX IF NOT EXISTS idx_history_changed_at ON public.job_history(changed_at);

CREATE TABLE IF NOT EXISTS public.transport_trips (
    trip_no TEXT PRIMARY KEY,
    job_no TEXT,
    customer TEXT,
    driver TEXT,
    driver_name TEXT,
    transporter TEXT,
    plate_no TEXT,
    truck_type TEXT,
    pickup_location TEXT,
    pickup_date TEXT,
    delivery_location TEXT,
    deliver_date TEXT,
    return_depot TEXT,
    status TEXT,
    pod TEXT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_transport_job_no ON public.transport_trips(job_no);
CREATE INDEX IF NOT EXISTS idx_transport_customer ON public.transport_trips(customer);

CREATE TABLE IF NOT EXISTS public.snapshots (
    id SERIAL PRIMARY KEY,
    snapshot_date TEXT NOT NULL,
    total_jobs INTEGER NOT NULL,
    completed_jobs INTEGER NOT NULL,
    in_progress_jobs INTEGER NOT NULL,
    cancelled_jobs INTEGER NOT NULL,
    services_breakdown JSONB,
    monthly_breakdown JSONB,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
