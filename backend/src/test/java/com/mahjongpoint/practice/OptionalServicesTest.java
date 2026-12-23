package com.mahjongpoint.practice;

import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {"practice.enabled=false", "spring.datasource.url=invalid", "spring.datasource.password=",
        "photo.model-path=", "photo.detector-path=", "discard.bank-path="})
@AutoConfigureMockMvc
class OptionalServicesTest {
    @Autowired ApplicationContext context;
    @Autowired MockMvc mvc;

    @Test void disabledPracticeCreatesNoDatabaseOrScoringComponents() throws Exception {
        for (Class<?> type : new Class<?>[]{DataSource.class, JdbcTemplate.class, QuestionRepository.class,
                ScoreEngine.class, QuestionService.class, PracticeController.class}) {
            assertTrue(context.getBeansOfType(type).isEmpty(), type.getName());
        }
        mvc.perform(get("/api/practice/health")).andExpect(status().isNotFound());
    }

    @Test void missingModelAndBankPathsLeaveTheirEndpointsUnavailable() throws Exception {
        mvc.perform(get("/api/photo/status")).andExpect(status().isOk()).andExpect(jsonPath("$.available").value(false));
        mvc.perform(post("/api/photo/recognize").contentType("image/jpeg").content("x"))
                .andExpect(status().isServiceUnavailable());
        mvc.perform(get("/api/discard/questions")).andExpect(status().isServiceUnavailable())
                .andExpect(header().string("Cache-Control", "no-store"));
        mvc.perform(get("/api/discard/questions").header("Origin", "https://evil.example"))
                .andExpect(status().isForbidden());
    }
}
