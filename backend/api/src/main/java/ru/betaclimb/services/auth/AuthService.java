package ru.betaclimb.services.auth;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import ru.betaclimb.exceptions.AuthFailedException;
import ru.betaclimb.exceptions.ProfileNotFoundException;
import ru.betaclimb.repositories.AccountEntity;
import ru.betaclimb.repositories.AccountRepository;
import ru.betaclimb.repositories.ProfileRepository;

import java.util.UUID;

@Service
@Transactional(readOnly = true)
@RequiredArgsConstructor
public class AuthService {
    private final AccountRepository accounts;
    private final ProfileRepository profiles;
    private final GoogleIdentityVerifier google;
    private final AppleIdentityVerifier apple;

    @Transactional
    public SignedIn signInWithGoogle(String accessToken, String name) {
        return save(google.verify(accessToken), name);
    }

    @Transactional
    public SignedIn signInWithApple(String idToken, String name) {
        return save(apple.verify(idToken), name);
    }

    @Transactional
    public void link(UUID accountId, UUID profileId) {
        if (profiles.findById(profileId).isEmpty()) {
            throw new ProfileNotFoundException();
        }

        AccountEntity account = accounts.findById(accountId).orElseThrow(AuthFailedException::new);

        if (account.getProfileId() == null) {
            account.setProfileId(profileId);
            accounts.save(account);
        }
    }

    private SignedIn save(Identity identity, String fallbackName) {
        AccountEntity account = accounts
                .findByProviderAndSubject(identity.provider(), identity.subject())
                .orElseGet(AccountEntity::new);

        if (account.getSubject() == null) {
            account.setProvider(identity.provider());
            account.setSubject(identity.subject());
        }

        if (identity.email() != null) {
            account.setEmail(clip(identity.email(), 320));
        }

        String name = identity.name() != null ? identity.name() : clean(fallbackName);

        if (name != null) {
            account.setDisplayName(clip(name, 120));
        }

        AccountEntity saved = accounts.save(account);

        return new SignedIn(
                saved.getId(),
                saved.getProfileId(),
                saved.getEmail(),
                saved.getDisplayName()
        );
    }

    private static String clean(String value) {
        if (value == null) {
            return null;
        }

        String trimmed = value.trim();

        return trimmed.isEmpty() ? null : trimmed;
    }

    private static String clip(String value, int limit) {
        return value.length() <= limit ? value : value.substring(0, limit);
    }

    public record SignedIn(UUID accountId, UUID profileId, String email, String name) {
    }
}
