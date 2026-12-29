package ru.betaclimb.services;

import jakarta.servlet.MultipartConfigElement;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import ru.betaclimb.exceptions.AttemptNotFoundException;
import ru.betaclimb.exceptions.EmptyVideoException;
import ru.betaclimb.exceptions.MediaNotFoundException;
import ru.betaclimb.exceptions.ProfileNotFoundException;
import ru.betaclimb.exceptions.UnknownDisciplineException;
import ru.betaclimb.exceptions.UnsupportedVideoFormatException;
import ru.betaclimb.exceptions.UploadKeyAlreadyUsedException;
import ru.betaclimb.repositories.AttemptRepository;
import ru.betaclimb.repositories.AttemptRepository.StoredAttempt;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class AttemptService {
    private static final Logger LOG = LoggerFactory.getLogger(AttemptService.class);
    private static final Set<String> DISCIPLINES = Set.of(
            "bouldering",
            "lead",
            "speed"
    );
    private static final Map<String, String> PHONE_FORMATS = Map.ofEntries(
            Map.entry("mp4", "video/mp4"),
            Map.entry("m4v", "video/mp4"),
            Map.entry("mov", "video/quicktime"),
            Map.entry("qt", "video/quicktime"),
            Map.entry("webm", "video/webm"),
            Map.entry("mkv", "video/x-matroska"),
            Map.entry("3gp", "video/3gpp"),
            Map.entry("3gpp", "video/3gpp"),
            Map.entry("3g2", "video/3gpp2"),
            Map.entry("avi", "video/x-msvideo"),
            Map.entry("ts", "video/mp2t"),
            Map.entry("m2ts", "video/mp2t"),
            Map.entry("mts", "video/mp2t"),
            Map.entry("mpg", "video/mpeg"),
            Map.entry("mpeg", "video/mpeg"),
            Map.entry("ogv", "video/ogg")
    );

    private final AttemptRepository attempts;
    private final ProfileService profiles;
    private final VideoStorage storage;
    private final ObjectMapper json;
    private final ClimbReview review;
    private final MultipartConfigElement multipart;

    public long maxUploadBytes() {
        return multipart.getMaxFileSize();
    }

    public List<AttemptData> list(String owner, UUID profileId) {
        return attempts.list(owner, profileId)
                .stream()
                .map(AttemptData::from)
                .toList();
    }

    public AttemptData get(
            String owner,
            UUID profileId,
            UUID id
    ) {
        return AttemptData.from(requireAttempt(
                owner,
                profileId,
                id
        ));
    }

    public VideoStorage.StoredObject media(
            String owner,
            UUID profileId,
            UUID id
    ) {
        StoredAttempt attempt = requireAttempt(
                owner,
                profileId,
                id
        );
        String key = attempt.result()
                .path("playbackKey")
                .asString(attempt.sourceKey());

        if (!key.startsWith("betaclimb/" + id + "/") || key.contains("..")) {
            throw new MediaNotFoundException();
        }

        return storage.open(key);
    }

    public VideoStorage.StoredObject thumbnail(
            String owner,
            UUID profileId,
            UUID id
    ) {
        String key = requireAttempt(
                owner,
                profileId,
                id
        )
                .thumbnailKey()
                .orElseThrow(MediaNotFoundException::new);

        return storage.open(key);
    }

    public AttemptData createDraft(
            String owner,
            UUID profileId,
            UUID requestId,
            MultipartFile file
    ) {
        return create(
                owner,
                profileId,
                requestId,
                file,
                null,
                null,
                null,
                null,
                null,
                false,
                null,
                true
        );
    }

    public AttemptData create(
            String owner,
            UUID profileId,
            UUID requestId,
            MultipartFile file,
            String discipline,
            MultipartFile frame,
            Double durationSec,
            Double trimStartSec,
            Double trimEndSec,
            boolean reviewRequested,
            ConfirmedRoute confirmedRoute,
            boolean draft
    ) {
        var existing = attempts.findRequest(owner, requestId);

        if (existing.isPresent()) {
            return resultForProfile(existing.get(), profileId);
        }
        if (file.isEmpty()) {
            throw new EmptyVideoException();
        }

        ProfileData profile = profiles.find(profileId)
                .orElseThrow(ProfileNotFoundException::new)
                .profile();

        if (discipline == null || discipline.isBlank()) {
            List<String> known = profile.disciplines();
            discipline = known == null || known.isEmpty() ? "bouldering" : known.getFirst();
        }
        if (!DISCIPLINES.contains(discipline)) {
            throw new UnknownDisciplineException();
        }

        String fileName = displayName(file.getOriginalFilename());
        String type = videoType(file.getContentType(), fileName);
        String snapshot = json.writeValueAsString(profile);
        UUID id = UUID.randomUUID();
        String key = "betaclimb/" + id + "/source";
        byte[] jpeg = confirmedRoute == null && reviewRequested && review.available() ? readFrame(frame) : null;

        storage.upload(
                key,
                file,
                type
        );

        StoredAttempt stored = attempts.insert(
                owner,
                requestId,
                id,
                profileId,
                key,
                fileName,
                discipline,
                snapshot,
                draft ? "{\"draft\":true}" : uploadMetadata(
                        trimStartSec,
                        trimEndSec,
                        confirmedRoute
                ),
                jpeg == null,
                () -> discardUnused(key, id)
        );

        if (!stored.id().equals(id)) {
            discardUnused(key, id);
        } else if (jpeg != null) {
            review.start(
                    stored.id(),
                    jpeg,
                    durationSec == null ? 0 : durationSec,
                    profile
            );
        }

        return resultForProfile(stored, profileId);
    }

    public Optional<AttemptData> confirm(
            String owner,
            UUID profileId,
            UUID id,
            double start,
            double end,
            ConfirmedRoute route
    ) {
        return attempts.confirm(
                owner,
                profileId,
                id,
                uploadMetadata(start, end, route)
        ).map(AttemptData::from);
    }

    private String uploadMetadata(
            Double start,
            Double end,
            ConfirmedRoute confirmedRoute
    ) {
        var data = json.createObjectNode();
        if (start != null && end != null && Double.isFinite(start) && Double.isFinite(end)
                && start >= 0 && end - start > 0.05 && end - start <= 60) {
            data.put("trimStartSec", start);
            data.put("trimEndSec", end);
        }
        if (confirmedRoute != null) {
            data.set("confirmedRoute", json.valueToTree(confirmedRoute));
        }

        return json.writeValueAsString(data);
    }

    private static byte[] readFrame(MultipartFile frame) {
        if (frame == null || frame.isEmpty()) {
            return null;
        }

        try {
            return frame.getBytes();
        } catch (IOException error) {
            return null;
        }
    }

    private static AttemptData resultForProfile(StoredAttempt stored, UUID profileId) {
        if (!stored.profileId().equals(profileId)) {
            throw new UploadKeyAlreadyUsedException();
        }

        return AttemptData.from(stored);
    }

    private StoredAttempt requireAttempt(
            String owner,
            UUID profileId,
            UUID id
    ) {
        return attempts.find(
                owner,
                profileId,
                id
        )
                .orElseThrow(AttemptNotFoundException::new);
    }

    @Scheduled(fixedDelay = 3600000, initialDelay = 60000)
    public void expireDrafts() {
        for (var draft : attempts.expireDrafts()) {
            discardUnused(draft.sourceKey(), draft.id());
            draft.thumbnailKey().ifPresent(key -> discardUnused(key, draft.id()));
            String playback = draft.result().path("playbackKey").asString("");
            if (playback.startsWith("betaclimb/" + draft.id() + "/") && !playback.contains("..")) {
                discardUnused(playback, draft.id());
            }
        }
    }

    private void discardUnused(String key, UUID id) {
        try {
            storage.delete(key);
        } catch (RuntimeException error) {
            LOG.warn("Could not remove unused upload {}", id);
        }
    }

    private static String displayName(String name) {
        if (name == null || name.isBlank()) return "video";

        String clean = name
                .substring(
                        Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1
                )
                .replaceAll("\\p{Cntrl}", "")
                .strip();

        return clean.isEmpty() ? "video" : clean.substring(0, Math.min(clean.length(), 255));
    }

    private static String videoType(String contentType, String name) {
        if (contentType != null && contentType.matches("video/[A-Za-z0-9.+-]+")) return contentType;

        String extension = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        String type = PHONE_FORMATS.get(extension);

        if (type != null) return type;

        throw new UnsupportedVideoFormatException();
    }
}
