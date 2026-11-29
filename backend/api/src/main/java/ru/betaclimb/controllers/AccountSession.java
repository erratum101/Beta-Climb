package ru.betaclimb.controllers;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.web.util.WebUtils;

import java.time.Duration;
import java.util.UUID;

final class AccountSession {
    private static final String COOKIE = "betaclimb-account";

    private AccountSession() {}

    static void write(HttpServletRequest request, HttpServletResponse response, UUID accountId) {
        ResponseCookie issued = ResponseCookie.from(COOKIE, accountId.toString())
                .path("/api")
                .httpOnly(true)
                .sameSite("Lax")
                .secure(request.isSecure())
                .maxAge(Duration.ofDays(365))
                .build();
        response.addHeader(HttpHeaders.SET_COOKIE, issued.toString());
    }

    static UUID read(HttpServletRequest request) {
        Cookie cookie = WebUtils.getCookie(request, COOKIE);

        if (cookie == null || cookie.getValue() == null) {
            return null;
        }

        try {
            return UUID.fromString(cookie.getValue());
        } catch (IllegalArgumentException error) {
            return null;
        }
    }
}
