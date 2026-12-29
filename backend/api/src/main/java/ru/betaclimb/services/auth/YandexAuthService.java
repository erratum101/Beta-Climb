package ru.betaclimb.services.auth;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import ru.betaclimb.exceptions.AuthFailedException;
import ru.betaclimb.properties.YandexProperties;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class YandexAuthService {
    private static final Set<String> REDIRECTS = Set.of(
            "http://localhost:5173/login",
            "http://localhost:5174/login",
            "http://127.0.0.1:5173/login",
            "http://127.0.0.1:5174/login",
            "http://localhost:5175/login",
            "http://127.0.0.1:5175/login",
            "http://localhost:5187/login",
            "https://betaclimb.ru/login",
            "https://betaclimb.online/login",
            "https://www.betaclimb.ru/login",
            "https://www.betaclimb.online/login",
            "https://beta-climb-khaki.vercel.app/login"
    );

    private final YandexProperties yandex;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newHttpClient();

    public URI authorizeRedirect(String redirectUri) {
        requireClient();
        requireRedirect(redirectUri);

        String query = "response_type=code"
                + "&client_id=" + encode(yandex.clientId())
                + "&redirect_uri=" + encode(redirectUri)
                + "&scope=" + encode("login:info login:email");

        return URI.create("https://oauth.yandex.ru/authorize?" + query);
    }

    public YandexAccount exchange(String code, String redirectUri, String codeVerifier) {
        requireClient();
        requireRedirect(redirectUri);
        if (code == null || code.isBlank()) {
            throw new AuthFailedException("Не удалось войти через Яндекс.");
        }
        if (yandex.clientSecret().isBlank() && (codeVerifier == null || codeVerifier.isBlank())) {
            throw new AuthFailedException("Вход через Яндекс не настроен.");
        }

        String form = "grant_type=authorization_code"
                + "&code=" + encode(code)
                + "&client_id=" + encode(yandex.clientId());
        if (!yandex.clientSecret().isBlank()) {
            form += "&client_secret=" + encode(yandex.clientSecret());
        }
        if (codeVerifier != null && !codeVerifier.isBlank()) {
            form += "&code_verifier=" + encode(codeVerifier);
        }
        JsonNode token = post(
                "https://oauth.yandex.ru/token",
                form,
                "application/x-www-form-urlencoded",
                null
        );
        String accessToken = token.path("access_token").asString("");
        if (accessToken.isBlank()) {
            throw new AuthFailedException("Не удалось войти через Яндекс.");
        }

        JsonNode info = get("https://login.yandex.ru/info?format=json", "OAuth " + accessToken);
        String id = info.path("id").asString("");
        if (id.isBlank()) {
            throw new AuthFailedException("Яндекс не отдал данные аккаунта.");
        }

        String name = text(info, "real_name");
        if (name.isBlank()) {
            name = text(info, "display_name");
        }
        if (name.isBlank()) {
            name = text(info, "login");
        }

        String picture = "";
        if (!info.path("is_avatar_empty").asBoolean(true)) {
            String avatarId = text(info, "default_avatar_id");
            if (!avatarId.isBlank()) {
                picture = "https://avatars.yandex.net/get-yapic/" + avatarId + "/islands-200";
            }
        }

        return new YandexAccount(
                id,
                text(info, "default_email"),
                name,
                text(info, "sex"),
                text(info, "birthday"),
                picture
        );
    }

    private void requireClient() {
        if (yandex.clientId().isBlank()) {
            throw new AuthFailedException("Вход через Яндекс не настроен.");
        }
    }

    private void requireRedirect(String redirectUri) {
        if (redirectUri == null || !REDIRECTS.contains(redirectUri)) {
            throw new AuthFailedException("Некорректный адрес возврата.");
        }
    }

    private JsonNode post(String url, String body, String contentType, String authorization) {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url))
                .POST(HttpRequest.BodyPublishers.ofString(body));
        if (contentType != null) {
            request.header("Content-Type", contentType);
        }
        if (authorization != null) {
            request.header("Authorization", authorization);
        }

        return send(request);
    }

    private JsonNode get(String url, String authorization) {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url))
                .header("Authorization", authorization)
                .GET();

        return send(request);
    }

    private JsonNode send(HttpRequest.Builder request) {
        try {
            HttpResponse<String> response = http.send(
                    request.build(),
                    HttpResponse.BodyHandlers.ofString()
            );
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw new AuthFailedException("Не удалось войти через Яндекс.");
            }

            return json.readTree(response.body());
        } catch (AuthFailedException error) {
            throw error;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new AuthFailedException("Не удалось войти через Яндекс.");
        } catch (Exception error) {
            throw new AuthFailedException("Не удалось войти через Яндекс.");
        }
    }

    private static String text(JsonNode node, String field) {
        return node.path(field).asString("");
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    public record YandexAccount(
            String id,
            String email,
            String name,
            String sex,
            String birthday,
            String picture
    ) {
    }
}
