package ru.betaclimb.controllers;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import ru.betaclimb.services.auth.AuthService;
import ru.betaclimb.services.auth.AuthService.SignedIn;

import java.util.UUID;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {
    private final AuthService auth;

    @PostMapping("/google")
    public SignedInResponse google(
            @Valid @RequestBody TokenRequest body,
            HttpServletRequest request,
            HttpServletResponse response
    ) {
        return respond(auth.signInWithGoogle(body.token(), body.name()), request, response);
    }

    @PostMapping("/apple")
    public SignedInResponse apple(
            @Valid @RequestBody TokenRequest body,
            HttpServletRequest request,
            HttpServletResponse response
    ) {
        return respond(auth.signInWithApple(body.token(), body.name()), request, response);
    }

    @PostMapping("/link")
    public ResponseEntity<Void> link(
            @Valid @RequestBody LinkRequest body,
            HttpServletRequest request
    ) {
        UUID accountId = AccountSession.read(request);

        if (accountId != null) {
            auth.link(accountId, body.profileId());
        }

        return ResponseEntity.noContent().build();
    }

    private static SignedInResponse respond(
            SignedIn signedIn,
            HttpServletRequest request,
            HttpServletResponse response
    ) {
        AccountSession.write(request, response, signedIn.accountId());

        return new SignedInResponse(signedIn.profileId(), signedIn.email(), signedIn.name());
    }

    public record TokenRequest(
            @NotBlank @Size(max = 12_000) String token,
            @Size(max = 120) String name
    ) {
    }

    public record LinkRequest(@NotNull UUID profileId) {
    }

    public record SignedInResponse(UUID profileId, String email, String name) {
    }
}
