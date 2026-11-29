package ru.betaclimb.exceptions;

import org.springframework.http.HttpStatus;

public final class AuthFailedException extends ApplicationException {
    public AuthFailedException() {
        this(HttpStatus.UNAUTHORIZED, "Не удалось войти. Попробуй ещё раз.");
    }

    public AuthFailedException(HttpStatus httpStatus, String message) {
        super(httpStatus, ApplicationStatus.AUTH_FAILED, message);
    }

    public static AuthFailedException unavailable() {
        return new AuthFailedException(
                HttpStatus.SERVICE_UNAVAILABLE,
                "Вход через этот сервис ещё не настроен."
        );
    }
}
