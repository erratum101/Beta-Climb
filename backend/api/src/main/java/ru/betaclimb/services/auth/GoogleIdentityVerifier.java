package ru.betaclimb.services.auth;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;
import ru.betaclimb.exceptions.AuthFailedException;
import ru.betaclimb.properties.AuthProperties;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

@Component
public class GoogleIdentityVerifier {
    private final AuthProperties properties;
    private final ObjectMapper mapper;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();

    public GoogleIdentityVerifier(AuthProperties properties, ObjectMapper mapper) {
        this.properties = properties;
        this.mapper = mapper;
    }

    public Identity verify(String accessToken) {
        if (properties.googleClientId().isBlank()) {
            throw AuthFailedException.unavailable();
        }

        if (accessToken.isBlank() || accessToken.length() > 4096) {
            throw new AuthFailedException();
        }

        JsonNode inspected = get(tokenInfo(accessToken), null);
        String audience = firstText(inspected, "aud", "azp", "audience", "issued_to");

        if (!properties.googleClientId().equals(audience)) {
            throw new AuthFailedException();
        }

        JsonNode profile = get(URI.create("https://www.googleapis.com/oauth2/v3/userinfo"), accessToken);
        String subject = profile.path("sub").asText("");

        if (subject.isBlank() || rejectedEmail(profile)) {
            throw new AuthFailedException();
        }

        return new Identity(
                "google",
                subject,
                blankToNull(profile.path("email").asText("")),
                blankToNull(profile.path("name").asText(""))
        );
    }

    private JsonNode get(URI uri, String bearer) {
        try {
            HttpRequest.Builder request = HttpRequest.newBuilder(uri)
                    .timeout(Duration.ofSeconds(8))
                    .GET();

            if (bearer != null) {
                request.header("Authorization", "Bearer " + bearer);
            }

            HttpResponse<String> response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() != 200) {
                throw new AuthFailedException();
            }

            return mapper.readTree(response.body());
        } catch (AuthFailedException error) {
            throw error;
        } catch (Exception error) {
            throw new AuthFailedException();
        }
    }

    private static URI tokenInfo(String accessToken) {
        return URI.create(
                "https://www.googleapis.com/oauth2/v3/tokeninfo?access_token="
                        + URLEncoder.encode(accessToken, StandardCharsets.UTF_8)
        );
    }

    private static String firstText(JsonNode node, String... names) {
        for (String name : names) {
            String value = node.path(name).asText("").trim();

            if (!value.isEmpty()) {
                return value;
            }
        }

        return "";
    }

    private static boolean rejectedEmail(JsonNode profile) {
        JsonNode verified = profile.get("email_verified");

        if (verified == null || verified.isNull()) {
            return false;
        }

        return !verified.asBoolean(false) && !"true".equals(verified.asText());
    }

    private static String blankToNull(String value) {
        String trimmed = value.trim();

        return trimmed.isEmpty() ? null : trimmed;
    }
}
