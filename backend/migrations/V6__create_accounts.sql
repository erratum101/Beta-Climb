CREATE TABLE accounts (
    id UUID PRIMARY KEY,
    email VARCHAR(80) NOT NULL,
    password_hash VARCHAR(100) NOT NULL,
    owner_token VARCHAR(43) NOT NULL,
    profile_id UUID NOT NULL REFERENCES athlete_profiles (id) ON DELETE CASCADE,
    CONSTRAINT accounts_email_unique UNIQUE (email),
    CONSTRAINT accounts_owner_token_unique UNIQUE (owner_token),
    CONSTRAINT accounts_profile_unique UNIQUE (profile_id),
    CONSTRAINT accounts_email_lower CHECK (email = lower(email))
);
