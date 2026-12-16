package com.flowops.requests.infrastructure.storage;

import com.flowops.shared.domain.BusinessRuleException;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;

import java.net.URI;
import java.time.Duration;
import java.util.UUID;

@Component
public class AttachmentStorage {
    private final String bucket;
    private final S3Client client;

    public AttachmentStorage(@Value("${flowops.attachments.bucket:}") String bucket,
                             @Value("${flowops.attachments.endpoint:}") String endpoint,
                             @Value("${flowops.attachments.region:ap-southeast-1}") String region) {
        this.bucket = bucket;
        if (bucket.isBlank()) {
            this.client = null;
        } else {
            var builder = S3Client.builder().region(Region.of(region))
                    .httpClientBuilder(UrlConnectionHttpClient.builder()).overrideConfiguration(config ->
                    config.apiCallTimeout(Duration.ofSeconds(30)).apiCallAttemptTimeout(Duration.ofSeconds(10)));
            if (!endpoint.isBlank()) {
                builder.endpointOverride(URI.create(endpoint)).serviceConfiguration(S3Configuration.builder()
                        .pathStyleAccessEnabled(true).chunkedEncodingEnabled(false).build());
            }
            this.client = builder.build();
        }
    }

    public boolean enabled() { return client != null; }

    public void put(UUID id, String mediaType, byte[] bytes) {
        requireClient().putObject(request -> request.bucket(bucket).key(key(id)).contentType(mediaType),
                RequestBody.fromBytes(bytes));
    }

    public byte[] read(UUID id) {
        return requireClient().getObjectAsBytes(request -> request.bucket(bucket).key(key(id))).asByteArray();
    }

    public void delete(UUID id) {
        requireClient().deleteObject(request -> request.bucket(bucket).key(key(id)));
    }

    @PreDestroy
    public void close() {
        if (client != null) client.close();
    }

    private S3Client requireClient() {
        if (client == null) throw new BusinessRuleException("ATTACHMENTS_DISABLED", "Kho chứng từ chưa được cấu hình");
        return client;
    }

    private String key(UUID id) { return "request-attachments/" + id; }
}
