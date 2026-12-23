package com.mahjongpoint.practice;

import com.zaxxer.hikari.HikariDataSource;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.jdbc.DataSourceProperties;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;

// Only database-backed practice needs a pool, a question index and the GraalJS contexts.
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "practice.enabled", havingValue = "true")
@EnableConfigurationProperties(DataSourceProperties.class)
@Import({QuestionRepository.class, QuestionService.class, ScoreEngine.class})
class PracticeConfiguration {
    @Bean
    @ConfigurationProperties("spring.datasource.hikari")
    HikariDataSource dataSource(DataSourceProperties properties) {
        if (properties.getPassword() == null || properties.getPassword().isBlank()) {
            throw new IllegalStateException("PRACTICE_ENABLED=true requires a database password (DB_PASSWORD)");
        }
        return properties.initializeDataSourceBuilder().type(HikariDataSource.class).build();
    }
}
