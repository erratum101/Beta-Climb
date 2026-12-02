package ru.betaclimb.controllers;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import ru.betaclimb.services.ProfileData;
import ru.betaclimb.services.auth.EmailAuthService;
import ru.betaclimb.services.auth.EmailAuthService.IssuedSession;

import java.util.UUID;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
@Tag(name = "Вход", description = "Вход и регистрация по имейлу.")
public class EmailAuthController {
    private final EmailAuthService accounts;

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Создать аккаунт", description = "Сохраняет профиль и аккаунт, ставит cookie betaclimb-owner.")
    public AuthSession register(
            @Valid @RequestBody RegisterRequest request,
            HttpServletRequest httpRequest,
            HttpServletResponse response
    ) {
        IssuedSession issued = accounts.register(
                request.email(),
                request.password(),
                request.profile(),
                BrowserOwner.readToken(httpRequest)
        );
        BrowserOwner.issue(httpRequest, response, issued.ownerToken());

        return new AuthSession(issued.profileId());
    }

    @PostMapping("/login")
    @Operation(summary = "Войти по имейлу", description = "Проверяет пароль и ставит cookie betaclimb-owner этого аккаунта.")
    public AuthSession login(
            @Valid @RequestBody LoginRequest request,
            HttpServletRequest httpRequest,
            HttpServletResponse response
    ) {
        IssuedSession issued = accounts.login(request.email(), request.password());
        BrowserOwner.issue(httpRequest, response, issued.ownerToken());

        return new AuthSession(issued.profileId());
    }

    public record RegisterRequest(
            @NotBlank @Email @Size(max = 80) String email,
            @NotBlank @Size(min = 8, max = 80) String password,
            @NotNull @Valid ProfileData profile
    ) {
    }

    public record LoginRequest(
            @NotBlank @Email @Size(max = 80) String email,
            @NotBlank @Size(max = 80) String password
    ) {
    }

    public record AuthSession(UUID profileId) {
    }
}
