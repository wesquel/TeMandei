package br.com.temandei.files.internal;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Iterator;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;

/**
 * JPG e PNG: decodifica e grava de novo. Isso tira EXIF (incluindo GPS), miniaturas, comentarios e qualquer carga
 * escondida depois do fim da imagem, e prova que o arquivo e uma imagem de verdade. A orientacao do EXIF e aplicada
 * aos pixels antes de ser descartada, para a foto nao sair deitada. Imagens enormes sao recusadas antes de decodificar
 * (bomba de descompressao) e as grandes sao reduzidas na leitura para nao estourar a memoria.
 */
final class ImageSanitizer {

    static final long MAX_PIXELS = 100_000_000L;
    /** Acima disto a imagem e lida com menos pixels (documentos continuam legiveis). */
    static final long COMFORTABLE_PIXELS = 24_000_000L;
    private static final float JPEG_QUALITY = 0.92f;

    private ImageSanitizer() {
    }

    static byte[] sanitize(byte[] content, ContentKind kind) throws Rejection {
        String format = kind == ContentKind.JPEG ? "jpeg" : "png";
        try (ImageInputStream input = ImageIO.createImageInputStream(new ByteArrayInputStream(content))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) {
                throw unreadable();
            }
            ImageReader reader = readers.next();
            try {
                reader.setInput(input, true, true);
                if (!reader.getFormatName().equalsIgnoreCase(format) && !(format.equals("jpeg") && reader.getFormatName().equalsIgnoreCase("jpg"))) {
                    throw unreadable();
                }
                long width = reader.getWidth(0);
                long height = reader.getHeight(0);
                if (width <= 0 || height <= 0 || width * height > MAX_PIXELS) {
                    throw new Rejection("IMAGEM_GRANDE_DEMAIS", "A imagem é grande demais (mais de 100 megapixels). "
                            + "Tire a foto em resolução menor e envie de novo.");
                }
                ImageReadParam param = reader.getDefaultReadParam();
                if (width * height > COMFORTABLE_PIXELS) {
                    int step = (int) Math.ceil(Math.sqrt((double) (width * height) / COMFORTABLE_PIXELS));
                    param.setSourceSubsampling(step, step, 0, 0);
                }
                BufferedImage image = reader.read(0, param);
                if (kind == ContentKind.JPEG) {
                    image = rotate(image, ExifOrientation.of(content));
                    return writeJpeg(image);
                }
                return writePng(image);
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException e) {
            throw unreadable();
        }
    }

    private static Rejection unreadable() {
        return new Rejection("IMAGEM_INVALIDA", "Não conseguimos abrir esta imagem. Ela pode estar danificada ou não "
                + "ser uma foto de verdade. Tire outra foto e envie de novo.");
    }

    private static byte[] writeJpeg(BufferedImage source) throws IOException {
        BufferedImage rgb = new BufferedImage(source.getWidth(), source.getHeight(), BufferedImage.TYPE_INT_RGB);
        Graphics2D g = rgb.createGraphics();
        try {
            g.setColor(Color.WHITE);
            g.fillRect(0, 0, rgb.getWidth(), rgb.getHeight());
            g.drawImage(source, 0, 0, null);
        } finally {
            g.dispose();
        }
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        try {
            ImageWriteParam param = writer.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionQuality(JPEG_QUALITY);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (MemoryCacheImageOutputStream stream = new MemoryCacheImageOutputStream(out)) {
                writer.setOutput(stream);
                // IIOImage sem metadados: nada de EXIF no resultado
                writer.write(null, new IIOImage(rgb, null, null), param);
            }
            return out.toByteArray();
        } finally {
            writer.dispose();
        }
    }

    private static byte[] writePng(BufferedImage source) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        if (!ImageIO.write(source, "png", out)) {
            throw new IOException("sem gravador de PNG");
        }
        return out.toByteArray();
    }

    /** Aplica a orientacao do EXIF (1 a 8) aos pixels. */
    static BufferedImage rotate(BufferedImage image, int orientation) {
        if (orientation < 2 || orientation > 8) {
            return image;
        }
        int w = image.getWidth();
        int h = image.getHeight();
        AffineTransform t = new AffineTransform();
        switch (orientation) {
            case 2 -> {
                t.scale(-1.0, 1.0);
                t.translate(-w, 0);
            }
            case 3 -> {
                t.translate(w, h);
                t.rotate(Math.PI);
            }
            case 4 -> {
                t.scale(1.0, -1.0);
                t.translate(0, -h);
            }
            case 5 -> {
                t.rotate(-Math.PI / 2);
                t.scale(-1.0, 1.0);
            }
            case 6 -> {
                t.translate(h, 0);
                t.rotate(Math.PI / 2);
            }
            case 7 -> {
                t.scale(-1.0, 1.0);
                t.translate(-h, 0);
                t.translate(0, w);
                t.rotate(3 * Math.PI / 2);
            }
            default -> {
                t.translate(0, w);
                t.rotate(3 * Math.PI / 2);
            }
        }
        boolean swap = orientation >= 5;
        int type = image.getType() == 0 ? BufferedImage.TYPE_INT_ARGB : image.getType();
        BufferedImage result = new BufferedImage(swap ? h : w, swap ? w : h, type);
        Graphics2D g = result.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_NEAREST_NEIGHBOR);
            g.drawImage(image, t, null);
        } finally {
            g.dispose();
        }
        return result;
    }
}
