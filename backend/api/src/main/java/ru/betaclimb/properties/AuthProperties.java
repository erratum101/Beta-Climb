package ru.betaclimb.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "auth")
public record AuthProperties(String googleClientId, String appleClientId) {
    public AuthProperties {
        googleClientId = googleClientId == null ? "" : googleClientId.trim();
        appleClientId = appleClientId == null ? "" : appleClientId.trim();
    }
}
