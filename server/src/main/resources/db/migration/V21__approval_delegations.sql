CREATE TABLE approval_delegations (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    workflow_step_id BIGINT NOT NULL REFERENCES workflow_steps(id) ON DELETE CASCADE,
    primary_user_id BIGINT NOT NULL REFERENCES users(id),
    substitute_user_id BIGINT NOT NULL REFERENCES users(id),
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    CHECK (starts_at < ends_at),
    CHECK (primary_user_id <> substitute_user_id)
);
CREATE INDEX ix_approval_delegations_step ON approval_delegations(workflow_step_id, primary_user_id, starts_at);
ALTER TABLE tasks ADD COLUMN delegation_id BIGINT REFERENCES approval_delegations(id);
