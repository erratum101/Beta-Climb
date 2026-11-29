package ru.betaclimb.services.auth;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;
import ru.betaclimb.exceptions.AuthFailedException;
import ru.betaclimb.properties.AuthProperties;

import java.math.BigInteger;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.spec.RSAPublicKeySpec;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;

@Component
public class AppleIdentityVerifier {
    private static final URI KEYS = URI.create("https://appleid.apple.com/auth/keys");
    private static final Duration FRESH = Duration.ofHours(1);

    private final AuthProperties properties;
    private final ObjectMapper mapper;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();
    private Map<String, PublicKey> keys = Map.of();
    private Instant fetchedAt = Instant.EPOCH;

    public AppleIdentityVerifier(AuthProperties properties, ObjectMapper mapper) {
        this.properties = properties;
        this.mapper = mapper;
    }

    public Identity verify(String idToken) {
        if (properties.appleClientId().isBlank()) {
            throw AuthFailedException.unavailable();
        }

        if (idToken.length() > 12_000) {
            throw new AuthFailedException();
        }

        JsonNode claims = Rs256.payload(idToken, keys(), mapper);
        String issuer = claims.path("iss").asText("");
        String audience = claims.path("aud").asText("");
        long expiresAt = claims.path("exp").asLong(0);
        String subject = claims.path("sub").asText("");

        if (!"https://appleid.apple.com".equals(issuer)
                || !properties.appleClientId().equals(audience)
                || expiresAt <= Instant.now().getEpochSecond()
                || subject.isBlank()) {
            throw new AuthFailedException();
        }

        return new Identity(
                "apple",
                subject,
                blankToNull(claims.path("email").asText("")),
                null
        );
    }

    private Map<String, PublicKey> keys() {
        if (Duration.between(fetchedAt, Instant.now()).compareTo(FRESH) < 0 && !keys.isEmpty()) {
            return keys;
        }

        try {
            HttpRequest request = HttpRequest.newBuilder(KEYS)
                    .timeout(Duration.ofSeconds(8))
                    .GET()
                    .build();
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() != 200) {
                throw new AuthFailedException();
            }

            JsonNode body = mapper.readTree(response.body());
            Map<String, PublicKey> next = new HashMap<>();

            for (JsonNode jwk : body.path("keys")) {
                if (!"RSA".equals(jwk.path("kty").asText())) {
                    continue;
                }

                BigInteger modulus = new BigInteger(1, Base64.getUrlDecoder().decode(jwk.path("n").asText()));
                BigInteger exponent = new BigInteger(1, Base64.getUrlDecoder().decode(jwk.path("e").asText()));
                PublicKey key = KeyFactory.getInstance("RSA")
                        .generatePublic(new RSAPublicKeySpec(modulus, exponent));
                next.put(jwk.path("kid").asText(), key);
            }

            if (next.isEmpty()) {
                throw new AuthFailedException();
            }

            keys = Map.copyOf(next);
            fetchedAt = Instant.now();

            return keys;
        } catch (AuthFailedException error) {
            throw error;
        } catch (Exception error) {
            throw new AuthFailedException();
        }
    }

    private static String blankToNull(String value) {
        String trimmed = value.trim();

        return trimmed.isEmpty() ? null : trimmed;
    }
}
