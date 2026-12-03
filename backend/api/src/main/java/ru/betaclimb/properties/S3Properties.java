package ru.betaclimb.properties;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;

import java.net.URI;

@Getter
@Setter
@ConfigurationProperties(prefix = "storage.s3")
public class S3Properties {
    private URI endpointUrl;
    private String regionName;
    private String bucketName;
    private String accessKey;
    private String secretKey;

    public void validate() {
        if (endpointUrl == null || regionName == null || regionName.isBlank()
                || bucketName == null || bucketName.isBlank()
                || accessKey == null || accessKey.isBlank()
                || secretKey == null || secretKey.isBlank()) {
            throw new IllegalStateException("S3 endpoint, region, bucket and static access credentials are required");
        }
    }
}
