package br.com.temandei.files.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import javax.imageio.ImageIO;

import br.com.temandei.files.FileInspector;
import br.com.temandei.files.FileInspector.Accepted;
import br.com.temandei.files.FileInspector.Rejected;
import br.com.temandei.files.FileInspector.Verdict;
import br.com.temandei.files.FileStorage;
import br.com.temandei.support.TestFiles;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** A inspecao olha os bytes, nao a extensao: cada ataque do plano da semana 4 tem um teste. */
class FileInspectorTest {

    private static final String KEY = "aa/bb/00000000-0000-0000-0000-000000000001";

    private final MemoryStorage storage = new MemoryStorage();
    private FileInspector inspector;

    @BeforeEach
    void setUp() {
        inspector = new FileInspectorImpl(storage, new StorageProperties("x".repeat(40), 25L * 1024 * 1024,
                new StorageProperties.Local("./unused"), new StorageProperties.S3("", "sa-east-1", "")));
    }

    private Verdict inspect(String name, byte[] content) {
        storage.put(KEY, content);
        return inspector.inspect(KEY, name);
    }

    private Rejected rejected(String name, byte[] content) {
        Verdict verdict = inspect(name, content);
        assertThat(verdict).as("deveria recusar " + name).isInstanceOf(Rejected.class);
        return (Rejected) verdict;
    }

    private Accepted accepted(String name, byte[] content) {
        Verdict verdict = inspect(name, content);
        assertThat(verdict).as(verdict instanceof Rejected r ? r.message() : "").isInstanceOf(Accepted.class);
        return (Accepted) verdict;
    }

    private static BufferedImage decode(byte[] bytes) throws Exception {
        return ImageIO.read(new ByteArrayInputStream(bytes));
    }

    // ------------------------------------------------------------------------------- tipo verdadeiro

    @Test
    void anExecutableRenamedToPdfIsRejected() {
        Rejected result = rejected("extrato.pdf", "MZ\u0090\u0000\u0003 programa do windows".getBytes(StandardCharsets.ISO_8859_1));

        assertThat(result.reason()).isEqualTo("CONTEUDO_DIFERENTE");
        assertThat(result.message()).contains("PDF de verdade");
    }

    @Test
    void aPngRenamedToJpgAndAZipRenamedToPdfAreRejected() {
        assertThat(rejected("foto.jpg", TestFiles.png(8, 8)).reason()).isEqualTo("CONTEUDO_DIFERENTE");
        assertThat(rejected("extrato.pdf", TestFiles.xlsx()).reason()).isEqualTo("CONTEUDO_DIFERENTE");
    }

    @Test
    void emptyFilesAndUnknownExtensionsAreRejected() {
        assertThat(rejected("vazio.pdf", new byte[0]).reason()).isEqualTo("ARQUIVO_VAZIO");
        assertThat(rejected("programa.exe", TestFiles.text("x")).reason()).isEqualTo("TIPO_NAO_PERMITIDO");
        assertThat(rejected("semextensao", TestFiles.text("x")).reason()).isEqualTo("TIPO_NAO_PERMITIDO");
    }

    // ------------------------------------------------------------------------------------------ PDF

    @Test
    void aNormalPdfIsAcceptedUntouchedWithItsHash() throws Exception {
        byte[] pdf = TestFiles.pdf("normal");

        Accepted result = accepted("extrato.PDF", pdf);

        assertThat(result.recoded()).isFalse();
        assertThat(result.sizeBytes()).isEqualTo(pdf.length);
        assertThat(result.sha256()).isEqualTo(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(pdf)));
        assertThat(storage.get(KEY)).isEqualTo(pdf);
    }

    @Test
    void pdfsWithJavaScriptEmbeddedFilesOrLaunchActionsAreRejected() {
        assertThat(rejected("a.pdf", TestFiles.pdfWithJavaScript()).reason()).isEqualTo("PDF_ATIVO");
        assertThat(rejected("b.pdf", TestFiles.pdfWithAttachment()).reason()).isEqualTo("PDF_ATIVO");
        assertThat(rejected("c.pdf", TestFiles.pdfWithLaunchAction()).reason()).isEqualTo("PDF_ATIVO");
        assertThat(rejected("a.pdf", TestFiles.pdfWithJavaScript()).message()).contains("scripts ou arquivos embutidos");
    }

    @Test
    void aPasswordProtectedPdfIsRejectedWithAClearMessage() {
        Rejected result = rejected("senha.pdf", TestFiles.pdfWithPassword());

        assertThat(result.reason()).isEqualTo("PDF_COM_SENHA");
        assertThat(result.message()).contains("protegido por senha");
    }

    @Test
    void aBrokenPdfIsRejected() {
        byte[] broken = ("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n" + "lixo".repeat(50)).getBytes(StandardCharsets.US_ASCII);

        assertThat(rejected("quebrado.pdf", broken).reason()).isEqualTo("PDF_INVALIDO");
    }

    // ----------------------------------------------------------------------------------------- XLSX

    @Test
    void aPlainSpreadsheetIsAccepted() {
        assertThat(accepted("planilha.xlsx", TestFiles.xlsx()).recoded()).isFalse();
    }

    @Test
    void spreadsheetsWithMacrosAreRejected() {
        assertThat(rejected("a.xlsx", TestFiles.xlsxWithMacro()).reason()).isEqualTo("XLSX_COM_MACRO");
        assertThat(rejected("b.xlsx", TestFiles.xlsxMacroEnabledContentType()).reason()).isEqualTo("XLSX_COM_MACRO");
        assertThat(rejected("a.xlsx", TestFiles.xlsxWithMacro()).message()).contains("macros");
    }

    @Test
    void aZipBombIsRejectedBeforeEatingMemory() {
        byte[] bomb = TestFiles.zipBomb();
        assertThat(bomb.length).as("o arquivo em si e pequeno").isLessThan(2 * 1024 * 1024);

        Rejected result = rejected("bomba.xlsx", bomb);

        assertThat(result.reason()).isEqualTo("XLSX_ZIP_BOMB");
        assertThat(result.message()).contains("grande demais depois de aberta");
    }

    @Test
    void passwordProtectedOrOldExcelFilesGetAHelpfulMessage() {
        Rejected result = rejected("antiga.xlsx", TestFiles.oleCompound());

        assertThat(result.reason()).isEqualTo("XLSX_COM_SENHA");
        assertThat(result.message()).contains("senha").contains(".xls");
    }

    @Test
    void zipsThatAreNotSpreadsheetsOrUsePathTraversalAreRejected() {
        assertThat(rejected("a.xlsx", TestFiles.xlsxWithoutWorkbook()).reason()).isEqualTo("XLSX_INVALIDO");
        assertThat(rejected("b.xlsx", TestFiles.zipWithTraversal()).reason()).isEqualTo("XLSX_INVALIDO");
    }

    // --------------------------------------------------------------------------------------- imagens

    @Test
    void aJpegLosesItsExifAndIsRecodedInPlace() throws Exception {
        byte[] original = TestFiles.jpegWithExif(40, 20, 1);
        assertThat(new String(original, StandardCharsets.ISO_8859_1)).contains("GPS-SECRETO");

        Accepted result = accepted("foto.jpg", original);

        byte[] stored = storage.get(KEY);
        assertThat(result.recoded()).isTrue();
        assertThat(result.sizeBytes()).isEqualTo(stored.length);
        assertThat(new String(stored, StandardCharsets.ISO_8859_1)).doesNotContain("GPS-SECRETO").doesNotContain("Exif");
        BufferedImage image = decode(stored);
        assertThat(image.getWidth()).isEqualTo(40);
        assertThat(image.getHeight()).isEqualTo(20);
    }

    @Test
    void thePhotoOrientationFromExifIsAppliedToThePixelsBeforeBeingDropped() throws Exception {
        // 2x1: vermelho a esquerda, azul a direita. Orientacao 6 = girar 90 graus no sentido horario.
        accepted("foto.jpg", TestFiles.jpegWithExif(40, 20, 6));

        BufferedImage image = decode(storage.get(KEY));
        assertThat(image.getWidth()).as("largura e altura trocam").isEqualTo(20);
        assertThat(image.getHeight()).isEqualTo(40);
        assertThat(dominant(image.getRGB(10, 5))).as("topo: o que estava a esquerda (vermelho)").isEqualTo("vermelho");
        assertThat(dominant(image.getRGB(10, 35))).as("base: o que estava a direita (azul)").isEqualTo("azul");
    }

    @Test
    void payloadHiddenAfterTheEndOfAJpegDoesNotSurvive() throws Exception {
        accepted("foto.jpg", TestFiles.withTrailingPayload(TestFiles.jpeg(30, 30)));

        assertThat(new String(storage.get(KEY), StandardCharsets.ISO_8859_1)).doesNotContain("CARGA-ESCONDIDA");
    }

    @Test
    void aPngIsRecodedAndKeepsItsPixels() throws Exception {
        byte[] original = TestFiles.withTrailingPayload(TestFiles.png(30, 10));

        Accepted result = accepted("print.png", original);

        assertThat(result.recoded()).isTrue();
        BufferedImage image = decode(storage.get(KEY));
        assertThat(image.getWidth()).isEqualTo(30);
        assertThat(dominant(image.getRGB(2, 2))).isEqualTo("vermelho");
        assertThat(dominant(image.getRGB(28, 2))).isEqualTo("azul");
        assertThat(new String(storage.get(KEY), StandardCharsets.ISO_8859_1)).doesNotContain("CARGA-ESCONDIDA");
    }

    @Test
    void corruptedAndHugeImagesAreRejected() {
        byte[] truncated = TestFiles.jpeg(50, 50);
        byte[] cut = java.util.Arrays.copyOf(truncated, 40);
        assertThat(rejected("quebrada.jpg", cut).reason()).isEqualTo("IMAGEM_INVALIDA");

        Rejected huge = rejected("gigante.png", TestFiles.pngClaiming(20_000, 20_000));
        assertThat(huge.reason()).isEqualTo("IMAGEM_GRANDE_DEMAIS");
        assertThat(huge.message()).contains("megapixels");
    }

    @Test
    void heicIsCheckedBySignatureOnlyBecauseJavaCannotDecodeIt() {
        assertThat(ImageIO.getImageReadersByFormatName("heic").hasNext())
                .as("se um dia houver leitor de HEIC, da para recodificar como as outras fotos").isFalse();

        Accepted ok = accepted("iphone.heic", TestFiles.heic());
        assertThat(ok.recoded()).isFalse();
        assertThat(rejected("falso.heic", TestFiles.text("isto nao e uma foto")).reason()).isEqualTo("CONTEUDO_DIFERENTE");
    }

    // ------------------------------------------------------------------------------------- texto

    @Test
    void csvXmlAndOfxMustBeRealText() {
        assertThat(accepted("a.csv", TestFiles.text("nome;valor\nJoão;10,50\n")).recoded()).isFalse();
        accepted("nfe.xml", TestFiles.text("<?xml version=\"1.0\"?><nfe><valor>10</valor></nfe>"));
        accepted("extrato.ofx", TestFiles.text("OFXHEADER:100\nDATA:OFXSGML\n<OFX><BANKMSGSRSV1/></OFX>"));

        assertThat(rejected("b.csv", new byte[] {'a', 0, 'b', 0, 1, 2, 3}).reason()).isEqualTo("CONTEUDO_NAO_TEXTO");
        assertThat(rejected("c.xml", TestFiles.text("<nfe><aberto></nfe>")).reason()).isEqualTo("XML_INVALIDO");
        assertThat(rejected("d.ofx", TestFiles.text("isto e um texto qualquer")).reason()).isEqualTo("OFX_INVALIDO");
    }

    @Test
    void xmlWithADoctypeIsRefusedToBlockExternalEntities() {
        String xxe = "<?xml version=\"1.0\"?><!DOCTYPE a [<!ENTITY e SYSTEM \"file:///etc/passwd\">]><a>&e;</a>";

        assertThat(rejected("xxe.xml", TestFiles.text(xxe)).reason()).isEqualTo("XML_INVALIDO");
    }

    // ----------------------------------------------------------------------------------- apoio

    private static String dominant(int rgb) {
        int r = (rgb >> 16) & 0xFF;
        int b = rgb & 0xFF;
        return r > b ? "vermelho" : "azul";
    }

    /** Armazenamento em memoria so para testar a inspecao. */
    private static final class MemoryStorage implements FileStorage {

        private final Map<String, byte[]> objects = new HashMap<>();

        @Override
        public void put(String key, byte[] content) {
            objects.put(key, content);
        }

        byte[] get(String key) {
            return objects.get(key);
        }

        @Override
        public void replace(String key, byte[] content) {
            if (!objects.containsKey(key)) {
                throw new IllegalStateException("inexistente");
            }
            objects.put(key, content);
        }

        @Override
        public InputStream open(String key) {
            return new ByteArrayInputStream(objects.get(key));
        }

        @Override
        public Optional<StoredObject> stat(String key) {
            return Optional.ofNullable(objects.get(key)).map(b -> new StoredObject(key, b.length, java.time.Instant.now()));
        }

        @Override
        public void delete(String key) {
            objects.remove(key);
        }

        @Override
        public SignedUrl signedUpload(String key, long sizeBytes, String contentType, Duration validity) {
            throw new UnsupportedOperationException();
        }

        @Override
        public SignedUrl signedDownload(String key, String downloadFileName, Duration validity) {
            return new SignedUrl(URI.create("http://x"), java.time.Instant.now(), Map.of());
        }

        @Override
        public SignedUrl signedView(String key, String fileName, String contentType, Duration validity) {
            return new SignedUrl(URI.create("http://x"), java.time.Instant.now(), Map.of());
        }
    }
}
