package ru.betaclimb;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import ru.betaclimb.repositories.AccountRepository;
import ru.betaclimb.services.VideoStorage;
import tools.jackson.databind.ObjectMapper;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "DB_SCHEMA=betaclimb")
@AutoConfigureMockMvc
@Import(PostgresTestConfiguration.class)
class EmailAuthTests {
    private static final String PROFILE = """
            {"nickname":"Test","heightCm":175,"weightKg":70,"ageYears":25,
             "experience":"gt1y","disciplines":["bouldering"],
             "maxGrade":"amateur","gender":"female","consentAccepted":true}
            """;

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate db;

    @Autowired
    ObjectMapper json;

    @Autowired
    AccountRepository accounts;

    @MockitoBean
    VideoStorage storage;

    @BeforeEach
    void clear() {
        db.execute("TRUNCATE TABLE athlete_profiles CASCADE");
    }

    @ParameterizedTest
    @ValueSource(strings = {"lt1m", "m1to6", "y1to2", "y3to5", "gt5y", "gt1y"})
    void pendingRegistrationResumesOnlyWithItsOriginalSession(String experience) throws Exception {
        MvcResult begin = mvc.perform(post("/api/auth/register/begin")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"resume@example.com","password":"example-pass"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String id = json.readTree(begin.getResponse().getContentAsString()).get("id").asString();
        String completion = "{\"id\":\"" + id + "\",\"profile\":" + PROFILE.replace("gt1y", experience) + "}";
        assertThat(accounts.count()).isZero();

        mvc.perform(post("/api/auth/register/complete")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(completion))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/auth/register/complete")
                        .session((MockHttpSession) begin.getRequest().getSession(false))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(completion))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.profileId").exists())
                .andExpect(cookie().exists("betaclimb-owner"));
    }

    @Test
    void registerAndLoginKeepTheSameOwner() throws Exception {
        Cookie existing = mvc.perform(get("/api/attempts").param("profileId", UUID.randomUUID().toString()))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getCookie("betaclimb-owner");
        MvcResult registered = mvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .cookie(existing)
                        .content(body("Ada@Example.com", "secret-pass")))
                .andExpect(status().isCreated())
                .andExpect(cookie().value("betaclimb-owner", existing.getValue()))
                .andReturn();
        String profileId = json.readTree(registered.getResponse().getContentAsString())
                .get("profileId")
                .asString();
        String hash = db.queryForObject(
                "SELECT password_hash FROM accounts WHERE email = ?",
                String.class,
                "ada@example.com"
        );

        assertThat(hash).startsWith("$2").doesNotContain("secret-pass");

        String attemptId = upload(profileId, existing);
        Cookie stranger = new Cookie("betaclimb-owner", "a".repeat(43));
        MvcResult loggedIn = mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .cookie(stranger)
                        .content("""
                                {"email":"ada@example.com","password":"secret-pass"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.profileId").value(profileId))
                .andExpect(cookie().value("betaclimb-owner", existing.getValue()))
                .andReturn();
        Cookie restored = loggedIn.getResponse().getCookie("betaclimb-owner");

        mvc.perform(get("/api/attempts").param("profileId", profileId).cookie(restored))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(attemptId));
        mvc.perform(get("/api/attempts").param("profileId", profileId).cookie(stranger))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isEmpty());
    }

    @Test
    void rejectsWrongPasswordUnknownEmailAndDuplicate() throws Exception {
        mvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body("ada@example.com", "secret-pass")))
                .andExpect(status().isCreated());

        mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"ada@example.com","password":"wrong-pass"}
                                """))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status").value("AUTH_FAILED"))
                .andExpect(jsonPath("$.message").value("Неверный имейл или пароль."));
        mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"missing@example.com","password":"secret-pass"}
                                """))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.message").value("Неверный имейл или пароль."));
        mvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body("ada@example.com", "secret-pass")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value("EMAIL_TAKEN"));
        mvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body("ada@example.com", "short")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value("INVALID_REQUEST"));
        assertThat(accounts.count()).isEqualTo(1);
    }

    private String body(String email, String password) {
        return """
                {"email":"%s","password":"%s","profile":%s}
                """.formatted(email, password, PROFILE);
    }

    private String upload(String profileId, Cookie owner) throws Exception {
        var response = mvc.perform(multipart("/api/attempts")
                        .file(new MockMultipartFile(
                                "file",
                                "climb.mp4",
                                "video/mp4",
                                new byte[]{1, 2, 3}
                        ))
                        .param("profileId", profileId)
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .cookie(owner))
                .andExpect(status().isAccepted())
                .andReturn()
                .getResponse();

        return json.readTree(response.getContentAsString())
                .get("id")
                .asString();
    }
}
