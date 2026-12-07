-- Shared platform client identities and source bindings. Additive migration.

CREATE TABLE IF NOT EXISTS platform_clients (
    id text PRIMARY KEY, user_id text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    identity_key text NOT NULL, name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, identity_key), UNIQUE (user_id, id)
  );

CREATE TABLE IF NOT EXISTS platform_locations (
    id text PRIMARY KEY, user_id text NOT NULL, client_id text NOT NULL,
    source_key text NOT NULL, kind text NOT NULL CHECK (kind IN ('google-place', 'search-area')),
    label text NOT NULL, latitude double precision, longitude double precision,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (user_id, client_id) REFERENCES platform_clients(user_id, id) ON DELETE CASCADE,
    UNIQUE (user_id, source_key), UNIQUE (user_id, id), UNIQUE (user_id, client_id, id)
  );

CREATE TABLE IF NOT EXISTS platform_resource_bindings (
    user_id text NOT NULL, source_type text NOT NULL, source_id text NOT NULL,
    client_id text NOT NULL, location_id text,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, source_type, source_id),
    FOREIGN KEY (user_id, client_id) REFERENCES platform_clients(user_id, id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, client_id, location_id) REFERENCES platform_locations(user_id, client_id, id) ON DELETE CASCADE
  );

CREATE INDEX IF NOT EXISTS platform_resource_client_idx ON platform_resource_bindings(user_id, client_id);

CREATE TABLE IF NOT EXISTS platform_product_access (
    user_id text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    product text NOT NULL, granted_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
    PRIMARY KEY (user_id, product)
  );
