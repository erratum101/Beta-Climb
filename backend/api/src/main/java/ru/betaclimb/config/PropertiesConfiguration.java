package ru.betaclimb.config;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import ru.betaclimb.properties.DeepseekProperties;
import ru.betaclimb.properties.StorageProperties;
import ru.betaclimb.properties.S3Properties;
import ru.betaclimb.properties.YandexProperties;

import java.net.http.HttpClient;
import java.time.Duration;

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties({DeepseekProperties.class, StorageProperties.class, S3Properties.class, YandexProperties.class})
public class PropertiesConfiguration {
    @Bean
    HttpClient frameReviewHttpClient() {
        return HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
    }
}
