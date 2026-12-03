package ru.betaclimb.services;

import org.springframework.core.io.Resource;
import org.springframework.web.multipart.MultipartFile;
import ru.betaclimb.exceptions.MediaNotFoundException;

import java.io.InputStream;
import java.util.regex.Pattern;

public interface VideoStorage {
    Pattern KEY = Pattern.compile("betaclimb/[0-9a-fA-F-]{36}(?:/[A-Za-z0-9._-]+)+");

    void upload(String key, MultipartFile file, String contentType);

    void delete(String key);

    StoredObject open(String key);

    static void checkKey(String key) {
        if (key == null || key.contains("..") || !KEY.matcher(key).matches()) {
            throw new MediaNotFoundException();
        }
    }

    record StoredObject(Resource body, String contentType) {
    }

    interface RangeReadable extends Resource {
        InputStream openRange(long firstByte, long lastByte);
    }
}
