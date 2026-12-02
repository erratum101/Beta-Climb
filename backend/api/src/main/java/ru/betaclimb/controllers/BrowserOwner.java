package ru.betaclimb.controllers;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.web.util.WebUtils;
import ru.betaclimb.services.auth.OwnerTokens;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;

final class BrowserOwner {
    private static final String COOKIE = "betaclimb-owner";

    private BrowserOwner() {}

    static String readToken(HttpServletRequest request) {
        Cookie cookie = WebUtils.getCookie(request, COOKIE);
        if (cookie == null || !OwnerTokens.valid(cookie.getValue())) {
            return null;
        }

        return cookie.getValue();
    }

    static void issue(HttpServletRequest request, HttpServletResponse response, String token) {
        ResponseCookie issued = ResponseCookie.from(COOKIE, token)
                .path("/api")
                .httpOnly(true)
                .sameSite("Lax")
                .secure(request.isSecure())
                .maxAge(Duration.ofDays(365))
                .build();
        response.addHeader(HttpHeaders.SET_COOKIE, issued.toString());
        response.setHeader(HttpHeaders.CACHE_CONTROL, "private, no-store");
    }

    static String resolve(HttpServletRequest request, HttpServletResponse response) {
        String token = readToken(request);
        if (token == null) {
            token = OwnerTokens.generate();
            issue(request, response, token);
        } else {
            response.setHeader(HttpHeaders.CACHE_CONTROL, "private, no-store");
        }

        return hash(token);
    }

    private static String hash(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.US_ASCII));

            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }
}
