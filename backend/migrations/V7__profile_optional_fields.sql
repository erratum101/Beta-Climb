ALTER TABLE athlete_profiles
    ALTER COLUMN height_cm DROP NOT NULL,
    ALTER COLUMN weight_kg DROP NOT NULL,
    ALTER COLUMN age_years DROP NOT NULL,
    ALTER COLUMN experience DROP NOT NULL,
    ALTER COLUMN max_grade DROP NOT NULL,
    ALTER COLUMN gender DROP NOT NULL;

DO $$
DECLARE
    constraint_name name;
BEGIN
    FOR constraint_name IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        WHERE t.relname = 'athlete_profiles'
          AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) ILIKE '%nickname%'
    LOOP
        EXECUTE format('ALTER TABLE athlete_profiles DROP CONSTRAINT %I', constraint_name);
    END LOOP;

    FOR constraint_name IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        WHERE t.relname = 'athlete_profiles'
          AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) ILIKE '%disciplines%'
    LOOP
        EXECUTE format('ALTER TABLE athlete_profiles DROP CONSTRAINT %I', constraint_name);
    END LOOP;
END $$;

ALTER TABLE athlete_profiles ADD CONSTRAINT athlete_profiles_nickname_check
    CHECK (char_length(nickname) <= 24);

ALTER TABLE athlete_profiles ADD CONSTRAINT athlete_profiles_disciplines_check CHECK (
    cardinality(disciplines) BETWEEN 0 AND 3
    AND disciplines <@ ARRAY['bouldering', 'lead', 'speed']::TEXT[]
    AND array_position(disciplines, NULL) IS NULL
);
