package com.mahjongpoint.practice;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.graalvm.polyglot.Context;
import org.graalvm.polyglot.Engine;
import org.graalvm.polyglot.HostAccess;
import org.graalvm.polyglot.Source;
import org.springframework.core.io.ClassPathResource;

public class ScoreEngine implements AutoCloseable {
    private final ObjectMapper mapper;
    private final Engine engine;
    private final ArrayBlockingQueue<Context> available;
    private final List<Context> contexts = new ArrayList<>();

    public ScoreEngine(ObjectMapper mapper, PracticeProperties properties) throws IOException {
        this.mapper = mapper;
        engine = Engine.newBuilder("js").option("engine.WarnInterpreterOnly", "false").build();
        available = new ArrayBlockingQueue<>(properties.engineContexts());
        String script;
        try (var input = new ClassPathResource("engine/scoring.js").getInputStream()) {
            script = new String(input.readAllBytes(), StandardCharsets.UTF_8);
        }
        Source source = Source.newBuilder("js", script, "scoring.js").build();
        try {
            for (int index = 0; index < properties.engineContexts(); index++) {
                Context context = Context.newBuilder("js").engine(engine).allowHostAccess(HostAccess.NONE)
                        .allowHostClassLookup(name -> false).allowIO(false).allowCreateThread(false).build();
                contexts.add(context);
                context.eval(source);
                available.add(context);
            }
        } catch (RuntimeException exception) { close(); throw exception; }
    }

    public JsonNode score(JsonNode input) {
        Context context = null;
        try {
            context = available.poll(3, TimeUnit.SECONDS);
            if (context == null) throw new ApiException(429, "算点服务繁忙，请稍后重试");
            String output = context.getBindings("js").getMember("scoreJson").execute(mapper.writeValueAsString(input)).asString();
            return mapper.readTree(output);
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new ApiException(503, "算点请求已中断");
        } catch (IOException exception) {
            throw new IllegalStateException("Scoring JSON conversion failed", exception);
        } finally { if (context != null) available.offer(context); }
    }

    @Override
    @PreDestroy
    public void close() {
        contexts.forEach(Context::close);
        engine.close();
    }
}
