CREATE TABLE request_attachments (
    id UUID PRIMARY KEY,
    request_id BIGINT REFERENCES requests(id) ON DELETE SET NULL,
    field_key VARCHAR(100) NOT NULL,
    file_name VARCHAR(250) NOT NULL,
    media_type VARCHAR(50) NOT NULL,
    size_bytes INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    retained_at TIMESTAMPTZ
);
CREATE INDEX ix_request_attachment_cleanup ON request_attachments (uploaded_at, id) WHERE retained_at IS NULL;
