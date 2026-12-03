package ru.betaclimb.services;

import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.io.FileSystemResource;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import ru.betaclimb.exceptions.MediaNotFoundException;
import ru.betaclimb.properties.StorageProperties;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;

@Service
@RequiredArgsConstructor
@ConditionalOnProperty(name = "storage.backend", havingValue = "file", matchIfMissing = true)
public class FileVideoStorage implements VideoStorage {
    private final StorageProperties properties;

    @PostConstruct
    void initialize() {
        try {
            Files.createDirectories(properties.dir());
        } catch (IOException error) {
            throw new IllegalStateException("Video storage directory is not writable", error);
        }
    }

    @Override
    public void upload(
            String key,
            MultipartFile file,
            String contentType
    ) {
        Path target = resolve(key);

        try {
            Files.createDirectories(target.getParent());
            try (InputStream input = file.getInputStream()) {
                Files.copy(
                        input,
                        target,
                        StandardCopyOption.REPLACE_EXISTING
                );
            }
            Files.writeString(
                    typePath(target),
                    contentType,
                    StandardCharsets.UTF_8
            );
        } catch (IOException error) {
            throw new UncheckedIOException(error);
        }
    }

    @Override
    public void delete(String key) {
        Path target = resolve(key);

        try {
            Files.deleteIfExists(target);
            Files.deleteIfExists(typePath(target));
        } catch (IOException error) {
            throw new UncheckedIOException(error);
        }
    }

    @Override
    public StoredObject open(String key) {
        Path target = resolve(key);

        if (!Files.isRegularFile(target)) {
            throw new MediaNotFoundException();
        }

        String contentType;

        try {
            contentType = Files.readString(typePath(target), StandardCharsets.UTF_8).trim();
        } catch (IOException error) {
            contentType = "";
        }
        if (contentType.isEmpty()) {
            contentType = "application/octet-stream";
        }

        return new StoredObject(new FileSystemResource(target), contentType);
    }

    private Path resolve(String key) {
        VideoStorage.checkKey(key);

        Path path = properties.dir().resolve(key).normalize();

        if (!path.startsWith(properties.dir())) {
            throw new MediaNotFoundException();
        }

        return path;
    }

    private static Path typePath(Path target) {
        return target.resolveSibling(target.getFileName() + ".type");
    }
}
