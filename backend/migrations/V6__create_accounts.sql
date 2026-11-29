CREATE TABLE accounts (
    id UUID PRIMARY KEY,
    provider VARCHAR(16) NOT NULL CHECK (provider IN ('google', 'apple')),
    subject VARCHAR(255) NOT NULL,
    email VARCHAR(320),
    display_name VARCHAR(120),
    profile_id UUID REFERENCES athlete_profiles (id) ON DELETE SET NULL,
    CONSTRAINT accounts_provider_subject_unique UNIQUE (provider, subject)
);
