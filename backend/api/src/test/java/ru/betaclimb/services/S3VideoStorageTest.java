package ru.betaclimb.services;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import ru.betaclimb.controllers.AttemptController;
import ru.betaclimb.exceptions.MediaNotFoundException;
import ru.betaclimb.properties.S3Properties;

import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class S3VideoStorageTest {
    private static final UUID VIDEO = UUID.randomUUID();
    private static final String KEY = "betaclimb/" + VIDEO + "/source";
    private static final String OBJECT = "/bucket/" + KEY;

    private HttpServer server;
    private S3VideoStorage storage;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.start();

        var properties = new S3Properties();
        properties.setEndpointUrl(URI.create("http://127.0.0.1:" + server.getAddress().getPort()));
        properties.setRegionName("ru-central1");
        properties.setBucketName("bucket");
        properties.setAccessKey("test");
        properties.setSecretKey("test");

        storage = new S3VideoStorage(properties);
        storage.initialize();
    }

    @AfterEach
    void stop() {
        storage.close();
        server.stop(0);
    }

    @Test
    void streamsRequestedSuffixFromTheBucketThroughTheMediaEndpoint() throws Exception {
        var receivedRange = new AtomicReference<String>();
        server.createContext(OBJECT, exchange -> {
            try (exchange) {
                exchange.getResponseHeaders().set("Content-Type", "video/quicktime");
                if ("HEAD".equals(exchange.getRequestMethod())) {
                    exchange.getResponseHeaders().set("Content-Length", "1000");
                    exchange.sendResponseHeaders(200, -1);
                } else {
                    receivedRange.set(exchange.getRequestHeaders().getFirst("Range"));
                    exchange.getResponseHeaders().set("Content-Range", "bytes 998-999/1000");
                    exchange.sendResponseHeaders(206, 2);
                    exchange.getResponseBody().write(new byte[]{1, 2});
                }
            }
        });
        var attempts = mock(AttemptService.class);
        when(attempts.media(any(), any(), any())).thenAnswer(invocation -> storage.open(KEY));
        var mvc = MockMvcBuilders.standaloneSetup(new AttemptController(attempts)).build();

        mvc.perform(get("/api/attempts/" + VIDEO + "/media")
                        .param("profileId", UUID.randomUUID().toString())
                        .header("Range", "bytes=-2"))
                .andExpect(status().isPartialContent())
                .andExpect(header().string("Content-Range", "bytes 998-999/1000"))
                .andExpect(content().contentType("video/quicktime"))
                .andExpect(content().bytes(new byte[]{1, 2}));
        assertThat(receivedRange.get()).isEqualTo("bytes=998-999");

        mvc.perform(get("/api/attempts/" + VIDEO + "/media")
                        .param("profileId", UUID.randomUUID().toString())
                        .header("Range", "bytes=1000-"))
                .andExpect(status().isRequestedRangeNotSatisfiable())
                .andExpect(header().string("Content-Range", "bytes */1000"));
    }

    @Test
    void uploadsTheSourceWithItsContentTypeAndDeletesTheSameKey() {
        var uploadedType = new AtomicReference<String>();
        var uploadedBody = new AtomicReference<String>();
        var lastMethod = new AtomicReference<String>();
        server.createContext(OBJECT, exchange -> {
            try (exchange) {
                lastMethod.set(exchange.getRequestMethod());
                if ("PUT".equals(exchange.getRequestMethod())) {
                    uploadedType.set(exchange.getRequestHeaders().getFirst("Content-Type"));
                    uploadedBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
                }
                exchange.sendResponseHeaders("HEAD".equals(exchange.getRequestMethod()) ? 404 : 200, -1);
            }
        });
        var file = new MockMultipartFile("file", "clip.mov", "video/quicktime", "movie".getBytes(StandardCharsets.UTF_8));

        storage.upload(KEY, file, "video/quicktime");
        assertThat(uploadedType.get()).isEqualTo("video/quicktime");
        assertThat(uploadedBody.get()).isEqualTo("movie");

        storage.delete(KEY);
        assertThat(lastMethod.get()).isEqualTo("DELETE");
        assertThatThrownBy(() -> storage.open(KEY)).isInstanceOf(MediaNotFoundException.class);
    }
}
