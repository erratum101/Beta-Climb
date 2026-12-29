package ru.betaclimb.services.auth;

import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import ru.betaclimb.exceptions.AuthFailedException;
import ru.betaclimb.exceptions.EmailTakenException;
import ru.betaclimb.repositories.AccountEntity;
import ru.betaclimb.repositories.AccountRepository;
import ru.betaclimb.services.ProfileData;
import ru.betaclimb.services.ProfileService;

import java.util.Locale;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class EmailAuthService {
    private final AccountRepository accounts;
    private final ProfileService profiles;
    private final PasswordEncoder passwords = new BCryptPasswordEncoder();
    private final String dummyHash = passwords.encode("beta-climb-missing-account");

    @Transactional
    public IssuedSession register(String email, String password, ProfileData profile, String currentToken) {
        return complete(begin(email, password), profile, currentToken);
    }

    public PendingRegistration begin(String email, String password) {
        String normalized = normalize(email);
        if (accounts.existsByEmail(normalized)) {
            throw new EmailTakenException();
        }
        return new PendingRegistration(UUID.randomUUID(), normalized, passwords.encode(password));
    }

    public record PendingRegistration(UUID id, String email, String passwordHash) implements java.io.Serializable {
    }

    @Transactional
    public IssuedSession complete(PendingRegistration pending, ProfileData profile, String currentToken) {
        String normalized = pending.email();
        if (accounts.existsByEmail(normalized)) {
            throw new EmailTakenException();
        }

        ProfileService.SavedProfile saved = profiles.create(profile);
        String token = ownerToken(currentToken);
        AccountEntity entity = new AccountEntity();
        entity.setEmail(normalized);
        entity.setPasswordHash(pending.passwordHash());
        entity.setOwnerToken(token);
        entity.setProfileId(saved.id());

        try {
            accounts.saveAndFlush(entity);
        } catch (DataIntegrityViolationException error) {
            throw new EmailTakenException();
        }

        return new IssuedSession(saved.id(), token);
    }

    @Transactional(readOnly = true)
    public IssuedSession login(String email, String password) {
        AccountEntity account = accounts.findByEmail(normalize(email)).orElse(null);
        if (account == null) {
            passwords.matches(password, dummyHash);
            throw new AuthFailedException("Неверный имейл или пароль.");
        }
        if (!passwords.matches(password, account.getPasswordHash())) {
            throw new AuthFailedException("Неверный имейл или пароль.");
        }

        return new IssuedSession(account.getProfileId(), account.getOwnerToken());
    }

    private String ownerToken(String current) {
        if (OwnerTokens.valid(current) && !accounts.existsByOwnerToken(current)) {
            return current;
        }

        return OwnerTokens.generate();
    }

    private String normalize(String email) {
        return email.trim().toLowerCase(Locale.ROOT);
    }

    public record IssuedSession(UUID profileId, String ownerToken) {
    }
}
