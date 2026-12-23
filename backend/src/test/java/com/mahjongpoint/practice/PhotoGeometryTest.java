package com.mahjongpoint.practice;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

/** Regression coverage for connected faces and arranging short hands with melds. */
class PhotoGeometryTest {
    @Test void findsAnObliqueConnectedHandAndTheWinningTileTouchingTheFrame() {
        BufferedImage image = canvas(1440, 1080);
        Graphics2D graphics = image.createGraphics();
        rectangle(graphics, 620, 0, 386, 156, 240); // Background tray continuing off the top.
        rectangle(graphics, 444, 234, 75, 70, 240);
        rectangle(graphics, 833, 224, 75, 61, 240);
        rectangle(graphics, 1320, 426, 120, 90, 240);
        for (int i = 0; i < 13; i++) {
            int x = i * 98, y = 453 - i / 2;
            rectangle(graphics, x, y, 92, 92, 240);
            if (i > 0) rectangle(graphics, x - 6, 490, 6, 4, 168);
        }
        graphics.dispose();
        PhotoGeometry geometry = new PhotoGeometry(image);
        var faces = geometry.locate();
        var groups = geometry.group(faces);
        assertEquals(16, faces.size());
        assertEquals(13, groups.get("hand").size());
        assertEquals(1, groups.get("win").size());
        assertEquals(1, groups.get("dora").size());
        assertEquals(1, groups.get("ura").size());
        for (int i = 0; i < 13; i++) {
            PhotoGeometry.Box face = groups.get("hand").get(i);
            assertTrue(Math.abs(face.x() + face.w() / 2.0 - (i * 98 + 46)) < 8);
        }
        PhotoGeometry.Box win = groups.get("win").get(0);
        assertEquals(image.getWidth(), win.x() + win.w());
    }

    @Test void splitsTwoTouchingTilesWithoutRequiringADarkGap() {
        for (int gap : new int[]{0, 1}) {
            BufferedImage image = canvas(1200, 540);
            Graphics2D graphics = image.createGraphics();
            for (int i = 0; i < 13; i++) rectangle(graphics, 50 + i * 51 - (i == 1 ? 8 - gap : 0), 210, 43, 62, 240);
            rectangle(graphics, 1080, 210, 43, 62, 240);
            graphics.dispose();
            PhotoGeometry geometry = new PhotoGeometry(image);
            assertEquals(14, geometry.locate().size(), "Gap " + gap);
            var groups = geometry.group(geometry.locate());
            assertEquals(13, groups.get("hand").size());
            assertEquals(1, groups.get("win").size());
        }
    }

    @Test void keepsFourSeparateMeldsBelowTheTwoConcealedAndWinningTiles() {
        BufferedImage image = canvas(1200, 540);
        Graphics2D graphics = image.createGraphics();
        rectangle(graphics, 60, 220, 43, 62, 240);
        rectangle(graphics, 1090, 220, 43, 62, 240);
        for (int group = 0; group < 4; group++) {
            for (int i = 0; i < 3; i++) rectangle(graphics, 60 + group * 275 + i * 51, 410, 43, 62, 240);
        }
        graphics.dispose();
        PhotoGeometry geometry = new PhotoGeometry(image);
        var groups = geometry.group(geometry.locate());
        assertEquals(1, groups.get("hand").size());
        assertEquals(1, groups.get("win").size());
        for (int group = 1; group <= 4; group++) assertEquals(3, groups.get("meld" + group).size());
        assertFalse(groups.containsKey("dora"));
        assertFalse(groups.containsKey("ura"));
    }

    @Test void kongFourthTilesDoNotIncreaseConcealedHandSize() {
        BufferedImage image = canvas(1200, 600);
        Graphics2D graphics = image.createGraphics();
        for (int i = 0; i < 4; i++) rectangle(graphics, 60 + i * 51, 240, 43, 62, 240);
        rectangle(graphics, 1090, 240, 43, 62, 240);
        for (int group = 0; group < 3; group++) {
            for (int i = 0; i < 4; i++) rectangle(graphics, 60 + group * 365 + i * 51, 440, 43, 62, 240);
        }
        graphics.dispose();
        PhotoGeometry geometry = new PhotoGeometry(image);
        var groups = geometry.group(geometry.locate());
        assertEquals(4, groups.get("hand").size());
        assertEquals(1, groups.get("win").size());
        for (int group = 1; group <= 3; group++) assertEquals(4, groups.get("meld" + group).size());
    }

    @Test void mixedPonsAndKongsDoNotTurnTheFourteenMeldTilesIntoAConcealedHand() {
        PhotoGeometry geometry = new PhotoGeometry(canvas(1200, 600));
        var faces = new java.util.ArrayList<PhotoGeometry.Box>();
        faces.add(new PhotoGeometry.Box(60, 220, 43, 62));
        faces.add(new PhotoGeometry.Box(1090, 220, 43, 62));
        for (int group = 0; group < 4; group++) {
            for (int i = 0; i < (group < 2 ? 3 : 4); i++) {
                faces.add(new PhotoGeometry.Box(30 + group * 290 + i * 51, 440, 43, 62));
            }
        }
        var groups = geometry.group(faces);
        assertEquals(1, groups.get("hand").size());
        assertEquals(1, groups.get("win").size());
        assertEquals(3, groups.get("meld1").size());
        assertEquals(3, groups.get("meld2").size());
        assertEquals(4, groups.get("meld3").size());
        assertEquals(4, groups.get("meld4").size());
    }

    @Test void estimatesTheSlopeWithoutAddingRotationToAFlatFace() {
        BufferedImage image = canvas(400, 300);
        Graphics2D graphics = image.createGraphics();
        graphics.setColor(new Color(240, 240, 240));
        for (int x = 0; x < 80; x++) graphics.fillRect(40 + x, 70 + x / 8, 1, 90);
        rectangle(graphics, 220, 70, 60, 90, 240);
        graphics.dispose();
        PhotoGeometry geometry = new PhotoGeometry(image);
        double tilt = geometry.tilt(new PhotoGeometry.Box(40, 70, 80, 100));
        assertTrue(tilt > .08 && tilt < .18);
        assertEquals(0, geometry.tilt(new PhotoGeometry.Box(220, 70, 60, 90)));
    }

    @Test void blankPicturesHaveNoTilesAndEmptyGroupingIsSafe() {
        PhotoGeometry dark = new PhotoGeometry(canvas(400, 300));
        assertTrue(dark.locate().isEmpty());
        assertTrue(dark.group(List.of()).isEmpty());
        BufferedImage white = canvas(400, 300);
        Graphics2D graphics = white.createGraphics();
        rectangle(graphics, 0, 0, 400, 300, 240);
        graphics.dispose();
        assertTrue(new PhotoGeometry(white).locate().isEmpty());
    }

    @Test void keepsExtrasInReviewRatherThanDiscardingThem() {
        PhotoGeometry geometry = new PhotoGeometry(canvas(1200, 600));
        var faces = new java.util.ArrayList<PhotoGeometry.Box>();
        for (int i = 0; i < 13; i++) faces.add(new PhotoGeometry.Box(30 + i * 55, 240, 43, 62));
        faces.add(new PhotoGeometry.Box(1100, 240, 43, 62));
        for (int i = 0; i < 5; i++) faces.add(new PhotoGeometry.Box(30 + i * 55, 440, 43, 62));
        var groups = geometry.group(faces);
        assertEquals(5, groups.get("unassigned").size());
        assertEquals(faces.size(), groups.values().stream().mapToInt(List::size).sum());
    }

    private static BufferedImage canvas(int width, int height) {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D graphics = image.createGraphics();
        rectangle(graphics, 0, 0, width, height, 55);
        graphics.dispose();
        return image;
    }

    private static void rectangle(Graphics2D graphics, int x, int y, int width, int height, int level) {
        graphics.setColor(new Color(level, level, level));
        graphics.fillRect(x, y, width, height);
    }
}
