package ru.betaclimb.controllers;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import ru.betaclimb.exceptions.AuthFailedException;
import ru.betaclimb.services.ProfileData;
import ru.betaclimb.services.auth.YandexProfiles;
import ru.betaclimb.services.auth.YandexAuthService;
import ru.betaclimb.services.auth.YandexAuthService.YandexAccount;

import java.io.IOException;
import java.util.UUID;

@RestController
@RequestMapping("/api/auth/yandex")
@RequiredArgsConstructor
@Tag(name = "Вход", description = "Вход через Яндекс.")
public class YandexAuthController {
    private static final String PENDING = "pendingYandexId";
    private final YandexAuthService yandex;
    private final YandexProfiles profiles;

    @GetMapping("/config")
    public Authorization config(@RequestParam("redirect_uri") String redirectUri) {
        return new Authorization(yandex.authorizeRedirect(redirectUri).toString());
    }

    public record Authorization(String url) {
    }

    @GetMapping("/start")
    @Operation(summary = "Начать вход через Яндекс", description = "Перенаправляет пользователя на страницу разрешения доступа Яндекса.")
    public void start(
            @RequestParam("redirect_uri") String redirectUri,
            HttpServletResponse response
    ) throws IOException {
        response.sendRedirect(yandex.authorizeRedirect(redirectUri).toString());
    }

    @PostMapping
    @Operation(summary = "Завершить вход через Яндекс", description = "Обменивает код возврата на данные аккаунта Яндекса.")
    public Result finish(
            @Valid @RequestBody YandexCodeRequest request,
            HttpServletRequest http,
            HttpServletResponse response
    ) {
        YandexAccount account = yandex.exchange(
                request.code(),
                request.redirectUri(),
                request.codeVerifier()
        );
        var existing = profiles.find(account.id());
        HttpSession previous = http.getSession(false);
        if (previous != null) previous.removeAttribute(PENDING);
        if (existing.isPresent()) {
            var issued = existing.get();
            BrowserOwner.issue(
                    http,
                    response,
                    issued.ownerToken()
            );
            return new Result(account.id(), issued.profileId());
        }

        HttpSession session = http.getSession();
        http.changeSessionId();
        session.setAttribute(PENDING, account.id());
        return new Result(account.id(), null);
    }

    @PostMapping("/register")
    public Result register(
            @Valid @RequestBody ProfileData profile,
            HttpServletRequest http,
            HttpServletResponse response
    ) {
        HttpSession session = http.getSession(false);
        if (session == null || !(session.getAttribute(PENDING) instanceof String id)) {
            throw new AuthFailedException("Сессия истекла. Войди через Яндекс ещё раз.");
        }

        var issued = profiles.register(id, profile);
        session.removeAttribute(PENDING);
        BrowserOwner.issue(
                http,
                response,
                issued.ownerToken()
        );
        return new Result(id, issued.profileId());
    }

    public record Result(String id, UUID profileId) {
    }

    public record YandexCodeRequest(
            @NotBlank String code,
            @NotBlank String redirectUri,
            String codeVerifier
    ) {
    }
}
