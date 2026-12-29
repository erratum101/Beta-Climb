package ru.betaclimb.controllers;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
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
import ru.betaclimb.exceptions.AuthFailedException;
import ru.betaclimb.services.ProfileData;
import ru.betaclimb.services.auth.EmailAuthService;
import ru.betaclimb.services.auth.EmailAuthService.IssuedSession;

import java.util.UUID;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
@Tag(name = "Вход", description = "Вход и регистрация по имейлу.")
public class EmailAuthController {
    private static final String PENDING = "pendingEmailRegistration";
    private final EmailAuthService accounts;

    @PostMapping("/register/begin")
    public RegistrationDraft begin(@Valid @RequestBody BeginRequest request, HttpServletRequest http) {
        var pending = accounts.begin(request.email(), request.password());
        HttpSession session = http.getSession();
        http.changeSessionId();
        session.setAttribute(PENDING, pending);
        return new RegistrationDraft(pending.id());
    }

    @PostMapping("/register/complete")
    @ResponseStatus(HttpStatus.CREATED)
    public AuthSession complete(
            @Valid @RequestBody CompleteRequest request,
            HttpServletRequest http,
            HttpServletResponse response
    ) {
        HttpSession session = http.getSession(false);
        if (session == null || !(session.getAttribute(PENDING) instanceof EmailAuthService.PendingRegistration pending)
                || !pending.id().equals(request.id())) {
            throw new AuthFailedException("Сессия регистрации истекла. Подтверди имейл и пароль ещё раз.");
        }

        IssuedSession issued = accounts.complete(
                pending,
                request.profile(),
                BrowserOwner.readToken(http)
        );
        session.removeAttribute(PENDING);
        BrowserOwner.issue(http, response, issued.ownerToken());
        return new AuthSession(issued.profileId());
    }

    public record BeginRequest(
            @NotBlank @Email @Size(max = 80) String email,
            @NotBlank @Size(min = 8, max = 80) String password
    ) {
    }

    public record RegistrationDraft(UUID id) {
    }

    public record CompleteRequest(@NotNull UUID id, @NotNull @Valid ProfileData profile) {
    }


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
