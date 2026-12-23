package com.mahjongpoint.practice;

import ai.onnxruntime.OrtException;
import com.mahjongpoint.practice.PhotoGeometry.Box;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Semaphore;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

@Service
public class PhotoRecognition {
    private static final Logger LOG = LoggerFactory.getLogger(PhotoRecognition.class);
    static final int MAX_BYTES = 6 * 1024 * 1024;
    private static final int MAX_FACES = 32;
    private final Semaphore slot = new Semaphore(1);
    private final PhotoDetector detector;
    private final PhotoClassifier classifier;

    record Rect(double x, double y, double w, double h) {}
    record Tile(String zone, Rect rect, String label, double confidence, double margin, boolean uncertain) {}
    private record Face(String zone, Rect rect, BufferedImage image) {}

    public PhotoRecognition(PhotoDetector detector, PhotoClassifier classifier) {
        this.detector = detector;
        this.classifier = classifier;
    }

    boolean available() { return detector.available() && classifier.available(); }

    List<Tile> recognize(InputStream input) {
        if (!available()) throw new ApiException(503, "服务端拍照识别未启用，请检查模型配置");
        if (!slot.tryAcquire()) throw new ApiException(429, "拍照识别正忙，请稍后重试");
        try {
            var photo = readPhoto(input);
            var preview = preview(photo);
            var geometry = new PhotoGeometry(preview);
            var boxes = PhotoDetector.refine(detector.detect(preview), geometry.locate());
            if (boxes.isEmpty()) return List.of();
            if (boxes.size() > MAX_FACES) throw new ApiException(422, "检测到超过 32 张牌，请移开背景杂牌后重新拍照");

            List<Face> faces = new ArrayList<>(boxes.size());
            double w = preview.getWidth(), h = preview.getHeight();
            geometry.group(boxes).forEach((zone, group) -> {
                for (Box box : group) {
                    var rect = new Rect(box.x() / w, box.y() / h, box.w() / w, box.h() / h);
                    faces.add(new Face(zone, rect, crop(photo, rect, geometry.tilt(box))));
                }
            });
            var predictions = classifier.classify(faces.stream().map(Face::image).toList());
            if (predictions.size() != boxes.size()) throw new ApiException(503, "识别结果不完整，请重新识别");
            List<Tile> result = new ArrayList<>(boxes.size());
            for (int i = 0; i < predictions.size(); i++) {
                var p = predictions.get(i);
                var face = faces.get(i);
                result.add(new Tile(face.zone, face.rect, p.label(), p.confidence(), p.margin(), p.uncertain()));
            }
            return result;
        } catch (ApiException expected) {
            throw expected;
        } catch (OrtException | RuntimeException failure) {
            LOG.warn("Photo inference failed: {}", failure.toString());
            throw new ApiException(503, "服务端识别暂时不可用，请稍后重试");
        } finally { slot.release(); }
    }

    private static BufferedImage readPhoto(InputStream input) {
        var reader = ImageIO.getImageReadersByFormatName("JPEG").next();
        try {
            byte[] jpeg = input.readNBytes(MAX_BYTES + 1);
            if (jpeg.length > MAX_BYTES) throw new ApiException(413, "上传照片不能超过 6 MB");
            try (var stream = new MemoryCacheImageInputStream(new ByteArrayInputStream(jpeg))) {
                reader.setInput(stream, true, true);
                int w = reader.getWidth(0), h = reader.getHeight(0);
                if (w < 320 || h < 180 || w > 2560 || h > 2560) {
                    throw new ApiException(400, "上传的照片至少为 320 × 180，最长边不超过 2560 像素");
                }
                return reader.read(0);
            }
        } catch (IOException | IllegalArgumentException invalid) {
            throw new ApiException(400, "无法读取 JPEG 照片，请重新选择");
        } finally { reader.dispose(); }
    }

    private static BufferedImage preview(BufferedImage photo) {
        double scale = 1440.0 / Math.max(photo.getWidth(), photo.getHeight());
        if (scale >= 1) return photo;
        var small = new BufferedImage((int) Math.round(photo.getWidth() * scale),
                (int) Math.round(photo.getHeight() * scale), BufferedImage.TYPE_INT_RGB);
        var graphics = small.createGraphics();
        try {
            graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            graphics.drawImage(photo, 0, 0, small.getWidth(), small.getHeight(), null);
        } finally { graphics.dispose(); }
        return small;
    }

    private static BufferedImage crop(BufferedImage photo, Rect rect, double tilt) {
        int size = PhotoClassifier.SIZE;
        var face = new BufferedImage(size, size, BufferedImage.TYPE_INT_RGB);
        var graphics = face.createGraphics();
        try {
            graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            graphics.fillRect(0, 0, size, size);
            graphics.translate(size / 2.0, size / 2.0);
            graphics.scale(size / (rect.w * photo.getWidth()), size / (rect.h * photo.getHeight()));
            graphics.rotate(-tilt);
            graphics.translate(-(rect.x + rect.w / 2) * photo.getWidth(), -(rect.y + rect.h / 2) * photo.getHeight());
            graphics.drawImage(photo, 0, 0, null);
        } finally { graphics.dispose(); }
        return face;
    }
}
