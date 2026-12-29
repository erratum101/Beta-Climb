CREATE TABLE yandex_accounts (
    yandex_id VARCHAR(128) PRIMARY KEY,
    profile_id UUID NOT NULL UNIQUE REFERENCES athlete_profiles (id) ON DELETE CASCADE,
    owner_token VARCHAR(43) NOT NULL UNIQUE
);
