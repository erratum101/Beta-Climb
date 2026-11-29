package ru.betaclimb.services.auth;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import ru.betaclimb.exceptions.AuthFailedException;

import java.nio.charset.StandardCharsets;
import java.security.PublicKey;
import java.security.Signature;
import java.util.Base64;
import java.util.Map;

final class Rs256 {
    private Rs256() {}

    static JsonNode payload(String token, Map<String, PublicKey> keys, ObjectMapper mapper) {
        String[] parts = token.split("\\.");

        if (parts.length != 3) {
            throw new AuthFailedException();
        }

        try {
            JsonNode header = mapper.readTree(decode(parts[0]));
            String kid = header.path("kid").asText("");
            PublicKey key = keys.get(kid);

            if (!"RS256".equals(header.path("alg").asText()) || key == null) {
                throw new AuthFailedException();
            }

            Signature signature = Signature.getInstance("SHA256withRSA");
            signature.initVerify(key);
            signature.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII));

            if (!signature.verify(decode(parts[2]))) {
                throw new AuthFailedException();
            }

            return mapper.readTree(decode(parts[1]));
        } catch (AuthFailedException error) {
            throw error;
        } catch (Exception error) {
            throw new AuthFailedException();
        }
    }

    private static byte[] decode(String part) {
        return Base64.getUrlDecoder().decode(part);
    }
}
