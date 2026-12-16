package com.flowops.reporting.api;

import com.flowops.shared.application.dto.PageResponse;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

import javax.xml.stream.XMLOutputFactory;
import javax.xml.stream.XMLStreamException;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.function.IntFunction;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

public final class TableExport {
    public enum Format { CSV, XLSX }
    private static final String SHEET_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";

    private TableExport() {}

    public static <T> List<T> allPages(IntFunction<PageResponse<T>> query) {
        var initial = query.apply(0);
        var rows = new ArrayList<>(initial.getItems());
        for (int index = 1; (long) index * initial.getSize() < initial.getTotal(); index++) {
            rows.addAll(query.apply(index).getItems());
        }
        return rows;
    }

    public static List<String> row(Object... values) {
        return java.util.Arrays.stream(values).map(value -> value == null ? "" : value.toString()).toList();
    }

    public static ResponseEntity<byte[]> write(Format format, String name, List<String> columns, List<List<String>> rows) {
        var sheet = new ArrayList<List<String>>();
        sheet.add(columns);
        sheet.addAll(rows);
        return ResponseEntity.ok()
                .header("Content-Disposition", "attachment; filename=\"" + name + "." + format.name().toLowerCase(java.util.Locale.ROOT) + "\"")
                .cacheControl(org.springframework.http.CacheControl.noStore())
                .contentType(format == Format.CSV ? new MediaType("text", "csv", StandardCharsets.UTF_8)
                        : MediaType.valueOf("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                .body(format == Format.CSV ? csv(sheet) : xlsx(sheet));
    }

    private static byte[] csv(List<List<String>> rows) {
        var out = new StringBuilder("\uFEFF");
        for (var row : rows) {
            out.append(String.join(",", row.stream().map(TableExport::csvCell).toList())).append("\r\n");
        }
        return out.toString().getBytes(StandardCharsets.UTF_8);
    }

    private static String csvCell(String value) {
        String trimmed = value.stripLeading();
        if ((!trimmed.isEmpty() && "=+-@".indexOf(trimmed.charAt(0)) >= 0)
                || value.startsWith("\t") || value.startsWith("\r") || value.startsWith("\n")) value = "'" + value;
        return "\"" + value.replace("\"", "\"\"") + "\"";
    }

    private static byte[] xlsx(List<List<String>> rows) {
        var bytes = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(bytes)) {
            entry(zip, "[Content_Types].xml", """
                    <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
                      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
                      <Default Extension="xml" ContentType="application/xml"/>
                      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
                      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
                    </Types>
                    """);
            entry(zip, "_rels/.rels", """
                    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
                      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
                    </Relationships>
                    """);
            entry(zip, "xl/workbook.xml", """
                    <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
                              xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
                      <sheets><sheet name="FlowOps" sheetId="1" r:id="rId1"/></sheets>
                    </workbook>
                    """);
            entry(zip, "xl/_rels/workbook.xml.rels", """
                    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
                      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
                    </Relationships>
                    """);
            zip.putNextEntry(new ZipEntry("xl/worksheets/sheet1.xml"));
            var xml = XMLOutputFactory.newFactory().createXMLStreamWriter(zip, "UTF-8");
            xml.writeStartDocument("UTF-8", "1.0");
            xml.writeStartElement("worksheet");
            xml.writeDefaultNamespace(SHEET_NS);
            xml.writeStartElement("sheetData");
            for (var row : rows) {
                xml.writeStartElement("row");
                for (var cell : row) {
                    xml.writeStartElement("c");
                    xml.writeAttribute("t", "inlineStr");
                    xml.writeStartElement("is");
                    xml.writeStartElement("t");
                    xml.writeAttribute("xml", "http://www.w3.org/XML/1998/namespace", "space", "preserve");
                    xml.writeCharacters(cell.replaceAll("[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F]", ""));
                    xml.writeEndElement();
                    xml.writeEndElement();
                    xml.writeEndElement();
                }
                xml.writeEndElement();
            }
            xml.writeEndElement();
            xml.writeEndElement();
            xml.writeEndDocument();
            xml.flush();
            zip.closeEntry();
        } catch (IOException error) {
            throw new UncheckedIOException(error);
        } catch (XMLStreamException error) {
            throw new IllegalStateException("Could not generate spreadsheet", error);
        }
        return bytes.toByteArray();
    }

    private static void entry(ZipOutputStream zip, String path, String content) throws IOException {
        zip.putNextEntry(new ZipEntry(path));
        zip.write(content.getBytes(StandardCharsets.UTF_8));
        zip.closeEntry();
    }
}
