package com.mahjongpoint.practice;

import java.awt.Color;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.file.Path;
import java.util.List;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import static org.junit.jupiter.api.Assertions.*;

/** Run with -Dphoto.testModelDir=local when the two ONNX models are installed. */
@EnabledIfSystemProperty(named = "photo.testModelDir", matches = ".+")
class PhotoPipelineTest {
    @Test void classifiesFourMeldsAndFlagsAmbiguousSmallFaces() throws Exception {
        var models = Path.of(System.getProperty("photo.testModelDir")).toAbsolutePath();
        var detector = new PhotoDetector(models.resolve("mahjong-yolon-best.onnx").toString());
        var classifier = new PhotoClassifier(models.resolve("haselab-classifier.onnx").toString());
        try {
            var recognition = new PhotoRecognition(detector, classifier);
            assertTrue(recognition.available(), "Both models must load");
            for (int scale : List.of(2, 1)) {
                var result = recognition.recognize(new ByteArrayInputStream(fourPons(scale)));
                assertEquals(14, result.size());
                for (String zone : List.of("hand", "win")) {
                    assertEquals(List.of("6p"), result.stream().filter(t -> t.zone().equals(zone))
                            .map(PhotoRecognition.Tile::label).toList());
                }
                int index = 0;
                for (String key : List.of("1m", "2p", "3s", "4z")) {
                    String zone = "meld" + ++index;
                    var meld = result.stream().filter(t -> t.zone().equals(zone)).toList();
                    assertEquals(3, meld.size());
                    for (var tile : meld) {
                        // At 43 x 62 pixels some strokes disappear. Never accept a wrong label without review.
                        if (scale == 1 && !key.equals(tile.label())) assertTrue(tile.uncertain(), tile::toString);
                        else assertEquals(key, tile.label());
                    }
                }
            }
        } finally {
            detector.close();
            classifier.close();
        }
    }

    private static byte[] fourPons(int scale) throws Exception {
        Path artwork = Path.of("../src/assets/tiles");
        var photo = new BufferedImage(1200 * scale, 540 * scale, BufferedImage.TYPE_INT_RGB);
        var g = photo.createGraphics();
        try {
            g.scale(scale, scale);
            g.setColor(new Color(0x263b31));
            g.fillRect(0, 0, 1200, 540);
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            var pair = ImageIO.read(artwork.resolve("6p.png").toFile());
            for (int x : new int[]{60, 1090}) g.drawImage(pair, x, 220, 43, 62, null);
            int x = 60;
            for (String key : List.of("1m", "2p", "3s", "4z")) {
                var tile = ImageIO.read(artwork.resolve(key + ".png").toFile());
                for (int i = 0; i < 3; i++) g.drawImage(tile, x + i * 51, 410, 43, 62, null);
                x += 275;
            }
        } finally { g.dispose(); }
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(photo, "jpeg", bytes);
        return bytes.toByteArray();
    }
}
