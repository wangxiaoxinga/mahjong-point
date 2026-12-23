package com.mahjongpoint.practice;

import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(properties = {"practice.enabled=true", "spring.datasource.url=jdbc:mysql://127.0.0.1:1/test",
        "spring.datasource.password=${random.uuid}", "spring.datasource.hikari.maximum-pool-size=3",
        "photo.model-path=", "photo.detector-path=", "discard.bank-path="})
class PracticeConfigurationTest {
    // Replace the only component that would open a connection at startup.
    @MockitoBean QuestionRepository repository;
    @Autowired HikariDataSource pool;
    @Autowired JdbcTemplate jdbc;
    @Autowired PracticeController controller;
    @Autowired ScoreEngine engine;

    @Test void enabledPracticeBindsReadOnlyJdbcAndStartsTheEngine() throws Exception {
        assertSame(pool, jdbc.getDataSource());
        assertTrue(pool.isReadOnly());
        assertEquals(3, pool.getMaximumPoolSize());
        assertNull(pool.getHikariPoolMXBean());
        assertEquals(1000, engine.score(TestInputs.input()).path("totalScore").asInt());
        assertEquals(503, controller.health().getStatusCode().value());
    }
}
