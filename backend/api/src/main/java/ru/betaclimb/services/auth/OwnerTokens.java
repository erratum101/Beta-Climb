package ru.betaclimb.services.auth;

import java.security.SecureRandom;
import java.util.Base64;
import java.util.regex.Pattern;

public final class OwnerTokens {
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Pattern TOKEN = Pattern.compile("[A-Za-z0-9_-]{43}");

    private OwnerTokens() {}

    public static String generate() {
        byte[] secret = new byte[32];
        RANDOM.nextBytes(secret);

        return Base64.getUrlEncoder()
                .withoutPadding()
                .encodeToString(secret);
    }

    public static boolean valid(String token) {
        return token != null && TOKEN.matcher(token).matches();
    }
}
