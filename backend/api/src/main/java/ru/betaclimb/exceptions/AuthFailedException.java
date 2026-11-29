package ru.betaclimb.exceptions;

import org.springframework.http.HttpStatus;

public final class AuthFailedException extends ApplicationException {
    public AuthFailedException(String message) {
        super(
                HttpStatus.UNAUTHORIZED,
                ApplicationStatus.AUTH_FAILED,
                message
        );
    }
}
