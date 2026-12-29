package ru.betaclimb;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder;
import ru.betaclimb.services.ProfileData;
import ru.betaclimb.services.ProfileService;
import ru.betaclimb.services.VideoStorage;
import ru.betaclimb.services.VideoStorage.StoredObject;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {"DB_SCHEMA=betaclimb", "deepseek.api-key=fixture", "deepseek.frame-review-enabled=true"})
@AutoConfigureMockMvc
@Import(PostgresTestConfiguration.class)
class AttemptApiTests {
    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate db;

    @Autowired
    ProfileService profiles;

    @Autowired
    ObjectMapper json;

    @MockitoBean
    VideoStorage storage;

    @MockitoBean
    HttpClient modelHttp;

    @Test
    void draftStaysPrivateUntilConfirmationAndRetriesDoNotEnqueueTwice() throws Exception {
        UUID profile = profile();
        Cookie owner = owner(profile);
        var response = mvc.perform(multipart("/api/attempts/drafts")
                        .file(new MockMultipartFile("file", "climb.mov", "video/quicktime", new byte[]{1, 2, 3}))
                        .param("profileId", profile.toString())
                        .header("Idempotency-Key", UUID.randomUUID())
                        .cookie(owner))
                .andExpect(status().isAccepted())
                .andReturn()
                .getResponse();
        UUID id = UUID.fromString(json.readTree(response.getContentAsString()).get("id").asString());

        mvc.perform(get("/api/attempts").param("profileId", profile.toString()).cookie(owner))
                .andExpect(jsonPath("$.length()").value(0));

        String route = """
                {"name":"Orange","grade":"5a","frameSec":0,
                 "holds":[{"id":"h1","bbox":[0.1,0.2,0.3,0.4],"color":"orange"}]}
                """;
        var confirm = multipart("/api/attempts/{id}/confirm", id)
                .file(new MockMultipartFile("confirmedRoute", "", "application/json", route.getBytes()))
                .param("profileId", profile.toString())
                .param("trimStartSec", "1")
                .param("trimEndSec", "3");
        mvc.perform(confirm.cookie(owner)).andExpect(status().isConflict());

        db.update("UPDATE videos SET result_data = result_data || jsonb_build_object('playbackKey', 'prepared.mp4') WHERE id = ?", id);
        db.update("UPDATE tasks SET status = 'succeeded' WHERE video_id = ?", id);
        for (int i = 0; i < 2; i++) {
            mvc.perform(confirm)
                    .andExpect(status().isAccepted())
                    .andExpect(jsonPath("$.routeName").value("Orange"));
        }

        mvc.perform(get("/api/attempts").param("profileId", profile.toString()).cookie(owner))
                .andExpect(jsonPath("$.length()").value(1));
        assertThat(db.queryForObject(
                "SELECT status FROM tasks WHERE video_id = ?",
                String.class,
                id
        )).isEqualTo("pending");
        verify(storage).upload(any(), any(), any());
    }

    @Test
    void frameReviewPublishesOnceWithoutEnqueuingTheVideo() throws Exception {
        UUID profile = profile();
        UUID requestId = UUID.randomUUID();
        Cookie owner = owner(profile);
        String answer = """
                {"moments":[{"category":"feet","title":"Стопа","problem":"Положение стопы","action":"Посмотрите на стопу"}]}
                """;
        HttpResponse<String> completion = mock();
        when(completion.statusCode()).thenReturn(200);
        when(completion.body()).thenReturn(json.writeValueAsString(
                Map.of("choices", List.of(Map.of("message", Map.of("content", answer))))));
        when(modelHttp.send(any(HttpRequest.class), org.mockito.ArgumentMatchers.<HttpResponse.BodyHandler<String>>any()))
                .thenReturn(completion);

        var result = mvc.perform(uploadRequest(profile, requestId, owner)
                        .file(new MockMultipartFile("frame", "frame.jpg", "image/jpeg", new byte[]{1, 2}))
                        .param("review", "true").param("durationSec", "10"))
                .andExpect(status().isAccepted())
                .andReturn();
        UUID id = UUID.fromString(json.readTree(result.getResponse().getContentAsString()).path("id").asString());

        await().atMost(Duration.ofSeconds(5)).untilAsserted(() ->
                mvc.perform(get("/api/attempts/" + id).param("profileId", profile.toString()).cookie(owner))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.status").value("ready"))
                        .andExpect(jsonPath("$.moments[0].title").value("Стопа")));
        mvc.perform(uploadRequest(profile, requestId, owner))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.id").value(id.toString()));

        assertThat(db.queryForObject("SELECT count(*) FROM tasks WHERE video_id = ?", Integer.class, id)).isZero();
        verify(modelHttp).send(any(HttpRequest.class), any());
    }

    @Test
    void missingFrameFallsBackToVideoQueue() throws Exception {
        UUID profile = profile();
        UUID requestId = UUID.randomUUID();
        Cookie owner = owner(profile);

        mvc.perform(uploadRequest(profile, requestId, owner).param("review", "true"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("processing"));

        assertThat(db.queryForObject(
                "SELECT t.type FROM tasks t JOIN videos v ON v.id = t.video_id WHERE v.request_id = ?",
                String.class,
                requestId
        )).isEqualTo("prepare_video");
    }

    @Test
    void uploadAndRetryPublishOneTaskAndPrivateResult() throws Exception {
        UUID profile = profile();
        UUID requestId = UUID.randomUUID();
        Cookie owner = owner(profile);
        String id = upload(
                profile,
                requestId,
                owner
        );
        assertThat(upload(
                profile,
                requestId,
                owner
        ))
                .isEqualTo(id);
        verify(storage, times(1))
                .upload(
                        any(),
                        any(),
                        eq("video/mp4")
                );
        assertThat(db.queryForObject(
                "SELECT count(*) FROM tasks WHERE video_id = ? AND status = 'pending' "
                        + "AND type = 'prepare_video'",
                Integer.class,
                UUID.fromString(id)
        ))
                .isEqualTo(1);
        assertThat(db.queryForObject(
                "SELECT profile_snapshot ->> 'experience' FROM videos WHERE id = ?",
                String.class,
                UUID.fromString(id)
        ))
                .isEqualTo("gt1y");

        String url = "/api/attempts/" + id;

        mvc.perform(get(url)
                .param("profileId", profile.toString())
                .cookie(owner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.owner_key").doesNotExist())
                .andExpect(jsonPath("$.fileName").value("climb.mp4"));
        mvc.perform(get(url).param("profileId", profile.toString()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.status").value("ATTEMPT_NOT_FOUND"));
        mvc.perform(get(url + "/media").param("profileId", profile.toString()))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/attempts").param("profileId", profile.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isEmpty());

        String playback = "betaclimb/" + id + "/runs/sample/prepared.mp4";

        db.update(
                "UPDATE videos SET result_data=jsonb_build_object('playbackKey', CAST(? AS text)) WHERE id=?",
                playback,
                UUID.fromString(id)
        );
        when(storage.open(playback))
                .thenReturn(new StoredObject(new ByteArrayResource("video".getBytes()), "video/mp4"));
        mvc.perform(get(url + "/media")
                .param("profileId", profile.toString())
                .cookie(owner))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.valueOf("video/mp4")))
                .andExpect(content().bytes("video".getBytes()));
        mvc.perform(get(url + "/media")
                .param("profileId", profile.toString())
                .cookie(owner)
                .header("Range", "bytes=0-1"))
                .andExpect(status().isPartialContent())
                .andExpect(header().string("Content-Range", "bytes 0-1/5"))
                .andExpect(content().bytes(new byte[]{'v', 'i'}));
    }

    @Test
    void onlyTheOwnerCanOpenTheThumbnailAfterItIsPublished() throws Exception {
        UUID profile = profile();
        Cookie owner = owner(profile);
        UUID id = UUID.fromString(upload(
                profile,
                UUID.randomUUID(),
                owner
        ));
        String thumbnail = "/api/attempts/" + id + "/thumbnail";
        String setThumbnail = "UPDATE videos SET result_data=jsonb_build_object('thumbnailKey', CAST(? AS text)) WHERE id=?";

        mvc.perform(get("/api/attempts")
                .param("profileId", profile.toString())
                .cookie(owner))
                .andExpect(jsonPath("$[0].thumbnailUrl").doesNotExist())
                .andExpect(jsonPath("$[0].mediaUrl").exists());
        mvc.perform(get(thumbnail)
                .param("profileId", profile.toString())
                .cookie(owner))
                .andExpect(status().isNotFound());
        db.update(
                setThumbnail,
                "betaclimb/" + UUID.randomUUID() + "/runs/sample/thumbnail.jpg",
                id
        );
        mvc.perform(get(thumbnail)
                .param("profileId", profile.toString())
                .cookie(owner))
                .andExpect(status().isNotFound());

        String key = "betaclimb/" + id + "/runs/sample/thumbnail.jpg";

        db.update(
                setThumbnail,
                key,
                id
        );
        when(storage.open(key))
                .thenReturn(new StoredObject(new ByteArrayResource("cover".getBytes()), "image/jpeg"));
        mvc.perform(get("/api/attempts")
                .param("profileId", profile.toString())
                .cookie(owner))
                .andExpect(jsonPath("$[0].thumbnailUrl").value(thumbnail + "?profileId=" + profile));
        mvc.perform(get(thumbnail).param("profileId", profile.toString()))
                .andExpect(status().isNotFound());
        mvc.perform(get(thumbnail)
                .param("profileId", UUID.randomUUID().toString())
                .cookie(owner))
                .andExpect(status().isNotFound());
        mvc.perform(get(thumbnail)
                .param("profileId", profile.toString())
                .cookie(owner))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.IMAGE_JPEG))
                .andExpect(content().bytes("cover".getBytes()));
        verify(storage).open(key);
    }

    @Test
    void concurrentCopiesOnlyRemoveTheLosingObject() throws Exception {
        UUID profile = profile();
        Cookie owner = owner(profile);
        UUID requestId = UUID.randomUUID();
        CyclicBarrier uploads = new CyclicBarrier(2);

        doAnswer(invocation -> {
            uploads.await(10, TimeUnit.SECONDS);

            return null;
        })
                .when(storage)
                .upload(
                        any(),
                        any(),
                        any()
                );

        Callable<String> send = () -> upload(
                profile,
                requestId,
                owner
        );

        try (var executor = Executors.newFixedThreadPool(2)) {
            var first = executor.submit(send);
            var second = executor.submit(send);

            String winner = first.get(20, TimeUnit.SECONDS);

            assertThat(second.get(20, TimeUnit.SECONDS)).isEqualTo(winner);

            var removed = org.mockito.ArgumentCaptor.forClass(String.class);
            verify(storage).delete(removed.capture());
            assertThat(removed.getValue()).isNotEqualTo("betaclimb/" + winner + "/source");
            assertThat(db.queryForObject(
                    "SELECT count(*) FROM tasks WHERE video_id = ?",
                    Integer.class,
                    UUID.fromString(winner)
            ))
                    .isEqualTo(1);
        }
    }

    @Test
    void rejectsEmptyVideoWithApplicationStatus() throws Exception {
        MockMultipartHttpServletRequestBuilder form = multipart("/api/attempts");
        form.file(new MockMultipartFile(
                "file",
                "empty.mp4",
                "video/mp4",
                new byte[0]
        ));

        mvc.perform(form.param("profileId", UUID.randomUUID().toString())
                .header("Idempotency-Key", UUID.randomUUID()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value("EMPTY_VIDEO"))
                .andExpect(jsonPath("$.message").value("Видео пустое."))
                .andExpect(jsonPath("$.httpStatus").doesNotHaveJsonPath());
    }

    @Test
    void failedEnqueueRollsBackVideoAndDiscardsItsObject() throws Exception {
        UUID profile = profile();
        UUID requestId = UUID.randomUUID();
        Cookie owner = owner(profile);

        db.execute("ALTER TABLE tasks ADD CONSTRAINT test_reject_prepare CHECK (type <> 'prepare_video') NOT VALID");
        try {
            mvc.perform(uploadRequest(
                    profile,
                    requestId,
                    owner
            ))
                    .andExpect(status().isInternalServerError())
                    .andExpect(jsonPath("$.status").value("INTERNAL_ERROR"))
                    .andExpect(jsonPath("$.message").value("Произошла внутренняя ошибка. Попробуй ещё раз."));
        } finally {
            db.execute("ALTER TABLE tasks DROP CONSTRAINT test_reject_prepare");
        }
        assertThat(db.queryForObject(
                "SELECT count(*) FROM videos WHERE request_id = ?",
                Integer.class,
                requestId
        ))
                .isZero();
        verify(storage).delete(any());
    }

    private UUID profile() {
        ProfileData data = ProfileData.builder()
                .nickname("Test")
                .heightCm(175)
                .weightKg(70)
                .ageYears(25)
                .experience("gt1y")
                .disciplines(List.of("bouldering"))
                .maxGrade("amateur")
                .gender("female")
                .consentAccepted(true)
                .build();

        return profiles.create(data).id();
    }

    private Cookie owner(UUID profile) throws Exception {
        return mvc.perform(get("/api/attempts").param("profileId", profile.toString()))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getCookie("betaclimb-owner");
    }

    private String upload(
            UUID profile,
            UUID requestId,
            Cookie owner
    ) throws Exception {
        var response = mvc.perform(uploadRequest(
                profile,
                requestId,
                owner
        ))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("processing"))
                .andReturn()
                .getResponse();

        return json.readTree(response.getContentAsString())
                .get("id")
                .asString();
    }

    private MockMultipartHttpServletRequestBuilder uploadRequest(
            UUID profile,
            UUID requestId,
            Cookie owner
    ) {
        MockMultipartHttpServletRequestBuilder form = multipart("/api/attempts");
        form.file(new MockMultipartFile(
                "file",
                "climb.mp4",
                "video/mp4",
                new byte[]{1, 2, 3}
        ));
        return form.param("profileId", profile.toString())
                .header("Idempotency-Key", requestId)
                .cookie(owner);
    }
}
