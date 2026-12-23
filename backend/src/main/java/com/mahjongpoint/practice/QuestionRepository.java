package com.mahjongpoint.practice;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import java.security.SecureRandom;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;

public class QuestionRepository {
    private static final Logger LOG = LoggerFactory.getLogger(QuestionRepository.class);
    static final long BUCKET_SIZE = 10_000_000L;
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final SecureRandom random = new SecureRandom();
    private volatile List<Bucket> buckets = List.of();

    public record Bucket(long number, int profile, long count) {}
    public record Selection(Bucket bucket, long offset) {}
    public record StoredQuestion(long id, int winner, int target, JsonNode input, JsonNode expected,
            int fu, int han, int yakuman, int points, int honba, int sticks, String platform, int year, int kyoku) {}

    public QuestionRepository(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        jdbc.setQueryTimeout(120);
    }

    @PostConstruct
    void initialize() {
        Integer incomplete = jdbc.queryForObject("SELECT COUNT(*) FROM datasets WHERE status <> 'complete'", Integer.class);
        if (incomplete == null || incomplete != 0) throw new IllegalStateException("Corpus import is incomplete");
        Long expected = jdbc.queryForObject("SELECT SUM(eligible_questions) FROM datasets", Long.class);
        List<Bucket> loaded = jdbc.query("SELECT id DIV 10000000 AS bucket,rule_profile_id,COUNT(*) AS total FROM wins FORCE INDEX(idx_quiz) WHERE quiz_eligible=1 GROUP BY rule_profile_id,bucket",
                (row, index) -> new Bucket(row.getLong("bucket"), row.getInt("rule_profile_id"), row.getLong("total")));
        long total = loaded.stream().mapToLong(Bucket::count).sum();
        if (expected == null || total < 1 || total != expected || loaded.stream().anyMatch(bucket -> bucket.profile() != 1 && bucket.profile() != 2)) {
            throw new IllegalStateException("Corpus question count or platform profiles do not match");
        }
        buckets = List.copyOf(loaded);
        jdbc.setQueryTimeout(10);
        LOG.info("Read-only question index ready: {} questions in {} buckets", total, buckets.size());
    }

    static Selection select(List<Bucket> choices, long ordinal) {
        if (ordinal < 0) throw new IllegalArgumentException("Invalid ordinal");
        for (Bucket bucket : choices) {
            if (ordinal < bucket.count()) return new Selection(bucket, ordinal);
            ordinal -= bucket.count();
        }
        throw new IllegalArgumentException("Invalid ordinal");
    }

    public boolean ready() { return !buckets.isEmpty(); }

    public StoredQuestion randomQuestion(String platform) {
        int profile = switch (platform) {
            case "all" -> 0;
            case "majsoul" -> 1;
            case "tenhou" -> 2;
            default -> throw new ApiException(400, "来源筛选无效");
        };
        List<Bucket> choices = buckets.stream().filter(bucket -> profile == 0 || bucket.profile() == profile).toList();
        long total = choices.stream().mapToLong(Bucket::count).sum();
        if (total == 0) throw new ApiException(503, "题库中没有符合条件的牌谱");
        Selection selection = select(choices, random.nextLong(total));
        String sql = """
                SELECT w.id,w.winner,w.target,w.question_input,w.expected_deltas,w.computed_fu,w.computed_han,
                    w.computed_yakuman,w.computed_points,w.effective_honba,w.allocated_riichi_sticks,
                    d.dataset_key,r.initial_event->>'$.kyoku' AS kyoku
                FROM (SELECT id FROM wins FORCE INDEX(idx_quiz)
                    WHERE quiz_eligible=1 AND rule_profile_id=? AND id>=? AND id<? ORDER BY id LIMIT ?,1) selected
                JOIN wins w ON w.id=selected.id JOIN games g ON g.id=w.game_id
                JOIN datasets d ON d.id=g.dataset_id JOIN rounds r ON r.id=w.round_id
                """;
        List<StoredQuestion> rows = jdbc.query(sql, (row, index) -> {
            try {
                String key = row.getString("dataset_key");
                return new StoredQuestion(row.getLong("id"), row.getInt("winner"), row.getInt("target"),
                        mapper.readTree(row.getString("question_input")), mapper.readTree(row.getString("expected_deltas")),
                        row.getInt("computed_fu"), row.getInt("computed_han"), row.getInt("computed_yakuman"), row.getInt("computed_points"),
                        row.getInt("effective_honba"), row.getInt("allocated_riichi_sticks"),
                        selection.bucket().profile() == 1 ? "majsoul" : "tenhou", Integer.parseInt(key.substring(key.length() - 4)), row.getInt("kyoku"));
            } catch (java.io.IOException exception) { throw new IllegalStateException("Invalid stored question JSON", exception); }
        }, selection.bucket().profile(), selection.bucket().number() * BUCKET_SIZE,
                (selection.bucket().number() + 1) * BUCKET_SIZE, selection.offset());
        if (rows.size() != 1) throw new IllegalStateException("Question index changed; restart the application");
        return rows.get(0);
    }
}
