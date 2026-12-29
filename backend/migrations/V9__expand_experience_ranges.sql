ALTER TABLE athlete_profiles
    DROP CONSTRAINT athlete_profiles_experience_check,
    ADD CONSTRAINT athlete_profiles_experience_check CHECK (
        experience IN ('lt1m', 'm1to3', 'm3to6', 'm6to12', 'gt1y', 'm1to6', 'y1to2', 'y3to5', 'gt5y')
    );
