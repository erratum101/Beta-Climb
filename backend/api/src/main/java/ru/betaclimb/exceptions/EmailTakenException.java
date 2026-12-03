package ru.betaclimb.exceptions;

import org.springframework.http.HttpStatus;

public final class EmailTakenException extends ApplicationException {
    public EmailTakenException() {
        super(
                HttpStatus.CONFLICT,
                ApplicationStatus.EMAIL_TAKEN,
                "Аккаунт с таким имейлом уже есть."
        );
    }
}
