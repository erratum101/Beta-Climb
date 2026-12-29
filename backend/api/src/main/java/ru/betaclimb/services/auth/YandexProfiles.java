package ru.betaclimb.services.auth;

import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import ru.betaclimb.services.ProfileData;
import ru.betaclimb.services.ProfileService;
import ru.betaclimb.services.auth.EmailAuthService.IssuedSession;

import java.util.Optional;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class YandexProfiles {
    private final JdbcTemplate db;
    private final EntityManager entities;
    private final ProfileService profiles;

    public Optional<IssuedSession> find(String id) {
        return db.query(
                "SELECT profile_id, owner_token FROM yandex_accounts WHERE yandex_id = ?",
                (row, index) -> new IssuedSession(row.getObject(1, UUID.class), row.getString(2)),
                id
        ).stream().findFirst();
    }

    @Transactional
    public IssuedSession register(String id, ProfileData profile) {
        UUID profileId = profiles.create(profile).id();
        entities.flush();
        String token = OwnerTokens.generate();

        db.update(
                "INSERT INTO yandex_accounts (yandex_id, profile_id, owner_token) VALUES (?, ?, ?)",
                id,
                profileId,
                token
        );

        return new IssuedSession(profileId, token);
    }
}
