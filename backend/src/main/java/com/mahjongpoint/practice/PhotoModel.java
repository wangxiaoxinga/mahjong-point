package com.mahjongpoint.practice;

import ai.onnxruntime.NodeInfo;
import ai.onnxruntime.OnnxJavaType;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;
import ai.onnxruntime.TensorInfo;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** The optional photo API must not prevent the scoring service from starting. */
final class PhotoModel {
    private static final Logger LOG = LoggerFactory.getLogger(PhotoModel.class);

    private PhotoModel() {}

    static OrtSession open(String path, String name, String input, long[] inputShape,
            String output, long[] outputShape, String classes) {
        if (path.isBlank()) return null;
        try {
            if (!Files.isRegularFile(Path.of(path))) throw new IllegalArgumentException("ONNX model file not found");
            try (var options = new OrtSession.SessionOptions()) {
                options.setIntraOpNumThreads(Math.min(4, Runtime.getRuntime().availableProcessors()));
                options.setInterOpNumThreads(1);
                var session = OrtEnvironment.getEnvironment().createSession(path, options);
                try {
                    if (session.getNumInputs() != 1 || session.getNumOutputs() != 1
                            || !matches(session.getInputInfo().get(input), inputShape)
                            || !matches(session.getOutputInfo().get(output), outputShape)
                            || (classes != null && !classes.equals(session.getMetadata().getCustomMetadata().get("mahjong.classes")))) {
                        throw new IllegalArgumentException("Unexpected model inputs, outputs or classes");
                    }
                    LOG.info("{} ready", name);
                    return session;
                } catch (OrtException | RuntimeException failure) {
                    session.close();
                    throw failure;
                }
            }
        } catch (OrtException | RuntimeException | LinkageError failure) {
            LOG.warn("{} unavailable: {}", name, failure.toString());
            return null;
        }
    }

    private static boolean matches(NodeInfo node, long[] expected) {
        return node != null && node.getInfo() instanceof TensorInfo tensor
                && tensor.type == OnnxJavaType.FLOAT && Arrays.equals(tensor.getShape(), expected);
    }
}
