package com.flowops.requests.api.dto;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonDeserializer;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

import java.io.IOException;

public class UpdateDraftDto {
    @Size(max = 250)
    private String title;
    @NotNull
    @JsonDeserialize(using = DecimalFormDataDeserializer.class)
    private JsonNode formData;
    @NotNull @PositiveOrZero
    private Long requestVersion;
    @NotNull @PositiveOrZero
    private Long editVersion;

    public UpdateDraftDto() {}

    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public JsonNode getFormData() { return formData; }
    public void setFormData(JsonNode formData) { this.formData = formData; }
    public Long getRequestVersion() { return requestVersion; }
    public void setRequestVersion(Long requestVersion) { this.requestVersion = requestVersion; }
    public Long getEditVersion() { return editVersion; }
    public void setEditVersion(Long editVersion) { this.editVersion = editVersion; }

    public static final class DecimalFormDataDeserializer extends JsonDeserializer<JsonNode> {
        @Override
        public JsonNode deserialize(JsonParser parser, DeserializationContext context) throws IOException {
            // Keep decimal form values exact before they reach PostgreSQL.
            return ((ObjectMapper) parser.getCodec()).reader()
                    .with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).readTree(parser);
        }
    }
}
