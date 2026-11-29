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
import java.util.List;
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
        PlatformCredentials creds;
        boolean bodyHasKey = request != null && (notBlank(request.apiKey()) || notBlank(request.accessToken()));
        if (bodyHasKey) {
            creds = new PlatformCredentials(request.apiKey(), request.accessToken(), request.refreshToken(),
                    request.clientId(), request.clientSecret());
        } else {
            creds = credentialRepository.findByUserIdAndPlatform(userId, platform)
                    .map(c -> new PlatformCredentials(
                            encryptionService.decrypt(c.encryptedApiKey()),
                            encryptionService.decrypt(c.encryptedAccessToken()),
                            encryptionService.decrypt(c.encryptedRefreshToken()),
                            encryptionService.decrypt(c.encryptedClientId()),
                            encryptionService.decrypt(c.encryptedClientSecret())))
                    .orElse(null);
            if (creds == null) {
                return new ConnectionTester.Result(false, null, "Paste a key first.");
            }
        }
        return connectionTester.test(platform, creds);
    }

    private static boolean notBlank(String s) {
        return s != null && !s.isBlank();
    }

    @GetMapping
    @Operation(summary = "Get all connected platforms")
    public List<CredentialStatusResponse> getAll(Authentication auth) {
        String userId = (String) auth.getPrincipal();
        return credentialRepository.findAllByUserId(userId).stream()
                .map(c -> new CredentialStatusResponse(c.platform(), c.connected(), c.connectedAt()))
                .collect(Collectors.toList());
    }

    @PostMapping("/{platform}")
    @Operation(summary = "Save credentials for a platform")
    public CredentialStatusResponse save(
            @PathVariable String platform,
            @RequestBody SaveCredentialRequest request,
            Authentication auth) {
        String userId = (String) auth.getPrincipal();

        // Remove existing if present
        credentialRepository.findByUserIdAndPlatform(userId, platform)
                .ifPresent(c -> credentialRepository.deleteById(c.id()));

        PlatformCredential credential = new PlatformCredential(
                null, userId, platform,
                encryptionService.encrypt(request.apiKey()),
                encryptionService.encrypt(request.accessToken()),
                encryptionService.encrypt(request.refreshToken()),
                encryptionService.encrypt(request.clientId()),
                encryptionService.encrypt(request.clientSecret()),
                true,
                LocalDateTime.now()
        );
        credentialRepository.save(credential);
        return new CredentialStatusResponse(platform, true, credential.connectedAt());
    }

    @DeleteMapping("/{platform}")
    @Operation(summary = "Disconnect a platform")
    public void delete(@PathVariable String platform, Authentication auth) {
        String userId = (String) auth.getPrincipal();
        credentialRepository.deleteByUserIdAndPlatform(userId, platform);
    }
}
