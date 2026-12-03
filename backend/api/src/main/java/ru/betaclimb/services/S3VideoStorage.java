package ru.betaclimb.services;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.io.AbstractResource;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import ru.betaclimb.exceptions.MediaNotFoundException;
import ru.betaclimb.properties.S3Properties;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.checksums.RequestChecksumCalculation;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.S3Exception;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;

@Service
@RequiredArgsConstructor
@ConditionalOnProperty(name = "storage.backend", havingValue = "s3")
public class S3VideoStorage implements VideoStorage {
    private final S3Properties properties;
    private S3Client client;

    @PostConstruct
    void initialize() {
        properties.validate();
        var credentials = AwsBasicCredentials.create(properties.getAccessKey(), properties.getSecretKey());
        var config = S3Configuration.builder()
                .pathStyleAccessEnabled(true)
                .chunkedEncodingEnabled(false)
                .build();

        client = S3Client.builder()
                .endpointOverride(properties.getEndpointUrl())
                .region(Region.of(properties.getRegionName()))
                .credentialsProvider(StaticCredentialsProvider.create(credentials))
                .serviceConfiguration(config)
                .requestChecksumCalculation(RequestChecksumCalculation.WHEN_REQUIRED)
                .build();
    }

    @Override
    public void upload(
            String key,
            MultipartFile file,
            String contentType
    ) {
        VideoStorage.checkKey(key);
        // Multipart uploads are spooled to disk; each SDK retry opens a new stream.
        var body = RequestBody.fromContentProvider(
                () -> {
                    try {
                        return file.getInputStream();
                    } catch (IOException error) {
                        throw new UncheckedIOException(error);
                    }
                },
                file.getSize(),
                contentType
        );

        client.putObject(request -> request.bucket(properties.getBucketName()).key(key).contentType(contentType), body);
    }

    @Override
    public void delete(String key) {
        VideoStorage.checkKey(key);
        client.deleteObject(request -> request.bucket(properties.getBucketName()).key(key));
    }

    @Override
    public StoredObject open(String key) {
        VideoStorage.checkKey(key);

        try {
            var head = client.headObject(request -> request.bucket(properties.getBucketName()).key(key));
            var resource = new ObjectResource(key, head.contentLength());
            var type = head.contentType();

            return new StoredObject(resource, type == null || type.isBlank() ? "application/octet-stream" : type);
        } catch (S3Exception error) {
            if (error.statusCode() == 404) {
                throw new MediaNotFoundException();
            }
            throw error;
        }
    }

    @PreDestroy
    void close() {
        client.close();
    }

    @RequiredArgsConstructor
    private class ObjectResource extends AbstractResource implements RangeReadable {
        private final String key;
        private final long size;

        @Override
        public String getDescription() {
            return key;
        }

        @Override
        public long contentLength() {
            return size;
        }

        @Override
        public InputStream getInputStream() {
            return client.getObject(request -> request.bucket(properties.getBucketName()).key(key));
        }

        @Override
        public InputStream openRange(long firstByte, long lastByte) {
            return client.getObject(request -> request
                    .bucket(properties.getBucketName())
                    .key(key)
                    .range("bytes=" + firstByte + "-" + lastByte));
        }
    }
}
