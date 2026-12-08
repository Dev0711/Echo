package com.echo.controller;

import com.echo.dto.CredentialStatusResponse;
import com.echo.dto.SaveCredentialRequest;
import com.echo.model.PlatformCredential;
import com.echo.platform.common.PlatformCredentials;
import com.echo.service.ConnectionTester;
import com.echo.repository.PlatformCredentialRepository;
import com.echo.security.EncryptionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/credentials")
@Tag(name = "Credentials", description = "Platform credential management")
public class CredentialsController {

    private final PlatformCredentialRepository credentialRepository;
    private final EncryptionService encryptionService;
    private final ConnectionTester connectionTester;

    public CredentialsController(PlatformCredentialRepository credentialRepository,
                                  EncryptionService encryptionService,
                                  ConnectionTester connectionTester) {
        this.credentialRepository = credentialRepository;
        this.encryptionService = encryptionService;
        this.connectionTester = connectionTester;
    }

    /**
     * Checks a key with one read-only call to the platform. Uses the key in the body when one is
     * given (testing before saving), otherwise the stored key.
     */
    @PostMapping("/{platform}/test")
    @Operation(summary = "Test platform credentials")
    public ConnectionTester.Result test(@PathVariable String platform,
                                        @RequestBody(required = false) SaveCredentialRequest request,
                                        Authentication auth) {
        String userId = (String) auth.getPrincipal();
        if (!connectionTester.supports(platform)) {
            return new ConnectionTester.Result(false, null, "Testing isn't available for this platform yet.");
        }
        PlatformCredential stored = credentialRepository.findByUserIdAndPlatform(userId, platform).orElse(null);
        Map<String, String> settings = request != null && request.settings() != null
                ? cleanSettings(request.settings()) : stored != null ? stored.settings() : null;
        PlatformCredentials creds;
        boolean bodyHasKey = request != null && (notBlank(request.apiKey()) || notBlank(request.accessToken()));
        if (bodyHasKey) {
            creds = new PlatformCredentials(request.apiKey(), request.accessToken(), request.refreshToken(),
                    request.clientId(), request.clientSecret(), settings);
        } else if (stored != null) {
            creds = new PlatformCredentials(
                    encryptionService.decrypt(stored.encryptedApiKey()),
                    encryptionService.decrypt(stored.encryptedAccessToken()),
                    encryptionService.decrypt(stored.encryptedRefreshToken()),
                    encryptionService.decrypt(stored.encryptedClientId()),
                    encryptionService.decrypt(stored.encryptedClientSecret()),
                    settings);
        } else {
            return new ConnectionTester.Result(false, null, "Paste a key first.");
        }
        return connectionTester.test(platform, creds);
    }

    private static boolean notBlank(String s) {
        return s != null && !s.isBlank();
    }

    /** Keeps settings small and plain: at most 12 entries, trimmed, values up to 300 characters. */
    static Map<String, String> cleanSettings(Map<String, String> raw) {
        if (raw == null) return null;
        Map<String, String> out = new LinkedHashMap<>();
        raw.forEach((k, v) -> {
            if (k == null || v == null || out.size() >= 12) return;
            String key = k.trim();
            String value = v.trim();
            if (key.isEmpty() || key.length() > 40 || value.isEmpty()) return;
            out.put(key, value.length() > 300 ? value.substring(0, 300) : value);
        });
        return out;
    }

    @GetMapping
    @Operation(summary = "Get all connected platforms")
    public List<CredentialStatusResponse> getAll(Authentication auth) {
        String userId = (String) auth.getPrincipal();
        return credentialRepository.findAllByUserId(userId).stream()
                .map(c -> new CredentialStatusResponse(c.platform(), c.connected(), c.connectedAt(), c.settings()))
                .collect(Collectors.toList());
    }

    @PostMapping("/{platform}")
    @Operation(summary = "Save credentials for a platform")
    public CredentialStatusResponse save(
            @PathVariable String platform,
            @RequestBody SaveCredentialRequest request,
            Authentication auth) {
        String userId = (String) auth.getPrincipal();

        PlatformCredential existing = credentialRepository.findByUserIdAndPlatform(userId, platform).orElse(null);
        boolean newKey = notBlank(request.apiKey()) || notBlank(request.accessToken());
        if (!newKey && existing == null) {
            throw new IllegalArgumentException("Paste a key first.");
        }
        Map<String, String> settings = request.settings() != null ? cleanSettings(request.settings())
                : existing != null ? existing.settings() : null;
        if (existing != null) credentialRepository.deleteById(existing.id());

        // Saving only settings (no new key) keeps the key that is already stored.
        PlatformCredential credential = newKey
                ? new PlatformCredential(null, userId, platform,
                        encryptionService.encrypt(request.apiKey()),
                        encryptionService.encrypt(request.accessToken()),
                        encryptionService.encrypt(request.refreshToken()),
                        encryptionService.encrypt(request.clientId()),
                        encryptionService.encrypt(request.clientSecret()),
                        true, LocalDateTime.now(), settings)
                : new PlatformCredential(null, userId, platform,
                        existing.encryptedApiKey(), existing.encryptedAccessToken(), existing.encryptedRefreshToken(),
                        existing.encryptedClientId(), existing.encryptedClientSecret(),
                        true, existing.connectedAt(), settings);
        credentialRepository.save(credential);
        return new CredentialStatusResponse(platform, true, credential.connectedAt(), credential.settings());
    }

    @DeleteMapping("/{platform}")
    @Operation(summary = "Disconnect a platform")
    public void delete(@PathVariable String platform, Authentication auth) {
        String userId = (String) auth.getPrincipal();
        credentialRepository.deleteByUserIdAndPlatform(userId, platform);
    }
}
