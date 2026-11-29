package ru.betaclimb.services.auth;

import tools.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import ru.betaclimb.exceptions.AuthFailedException;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.util.Base64;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class Rs256Test {
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void acceptsATokenSignedByTheMatchingKey() throws Exception {
        KeyPair pair = rsa();
        String token = jwt(pair, "key-1", "{\"sub\":\"climber\"}");

        String subject = Rs256.payload(token, Map.of("key-1", pair.getPublic()), mapper)
                .path("sub")
                .asText();

        assertEquals("climber", subject);
    }

    @Test
    void rejectsATokenSignedByAnotherKey() throws Exception {
        KeyPair signer = rsa();
        KeyPair other = rsa();
        String token = jwt(signer, "key-1", "{\"sub\":\"climber\"}");

        assertThrows(
                AuthFailedException.class,
                () -> Rs256.payload(token, Map.of("key-1", other.getPublic()), mapper)
        );
    }

    private static KeyPair rsa() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);

        return generator.generateKeyPair();
    }

    private static String jwt(KeyPair pair, String kid, String payload) throws Exception {
        String header = url("{\"alg\":\"RS256\",\"kid\":\"" + kid + "\"}");
        String body = url(payload);
        String signing = header + "." + body;
        Signature signature = Signature.getInstance("SHA256withRSA");
        signature.initSign(pair.getPrivate());
        signature.update(signing.getBytes(StandardCharsets.US_ASCII));

        return signing + "." + Base64.getUrlEncoder().withoutPadding().encodeToString(signature.sign());
    }

    private static String url(String value) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(value.getBytes(StandardCharsets.UTF_8));
    }
}
