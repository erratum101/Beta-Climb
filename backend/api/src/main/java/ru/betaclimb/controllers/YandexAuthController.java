package ru.betaclimb.controllers;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import ru.betaclimb.services.auth.YandexAuthService;
import ru.betaclimb.services.auth.YandexAuthService.YandexAccount;

import java.io.IOException;

@RestController
@RequestMapping("/api/auth/yandex")
@RequiredArgsConstructor
@Tag(name = "Вход", description = "Вход через Яндекс.")
public class YandexAuthController {
    private final YandexAuthService yandex;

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
    public YandexAccount finish(@Valid @RequestBody YandexCodeRequest request) {
        return yandex.exchange(
                request.code(),
                request.redirectUri(),
                request.codeVerifier()
        );
    }

    public record YandexCodeRequest(
            @NotBlank String code,
            @NotBlank String redirectUri,
            String codeVerifier
    ) {
    }
}
