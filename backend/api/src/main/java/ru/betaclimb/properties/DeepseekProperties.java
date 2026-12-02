package ru.betaclimb.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

@ConfigurationProperties(prefix = "deepseek")
public record DeepseekProperties(String apiKey, @DefaultValue("true") boolean frameReviewEnabled) {
    public DeepseekProperties {
        apiKey = apiKey == null ? "" : apiKey.trim();
    }

    public boolean frameReviewAvailable() {
        return frameReviewEnabled && !apiKey.isEmpty();
    }
}
