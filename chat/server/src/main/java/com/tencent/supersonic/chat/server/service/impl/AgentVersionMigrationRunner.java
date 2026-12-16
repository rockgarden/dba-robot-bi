package com.tencent.supersonic.chat.server.service.impl;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * Automatically consolidates legacy per-node s2_chat_app_config active rows into whole-bundle
 * s2_agent_version snapshots once on startup (idempotent).
 */
@Slf4j
@Component
@ConditionalOnProperty(name = "s2.agent.version.auto-migrate", havingValue = "true",
        matchIfMissing = true)
public class AgentVersionMigrationRunner implements ApplicationRunner {

    @Autowired
    private AgentVersionMigrationService migrationService;

    @Override
    public void run(ApplicationArguments args) {
        try {
            migrationService.migrateAllAgents();
        } catch (Exception e) {
            log.warn("Agent version auto-migration skipped or failed: {}", e.getMessage(), e);
        }
    }
}
