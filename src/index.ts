/**
 * Punto de entrada del microservicio de login.
 *
 * Compone las dependencias reales (base de datos, correo, tokens) y arranca el servidor HTTP.
 * Toda la logica de negocio vive en los servicios de dominio, que aqui solo se conectan.
 *
 * @author Andrés Mora <nelsonmora@periferia-it.com>
 * @version 1.0.0
 */
import 'dotenv/config';
import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { createApiKeyService } from './domain/api-key-service.js';
import { createAuthService } from './domain/auth-service.js';
import { createCodigoConfirmacionService } from './domain/codigo-confirmacion-service.js';
import { createCodigoLoginService } from './domain/codigo-login-service.js';
import { createMailService } from './domain/mail-service.js';
import { createPasswordHasher } from './domain/password-hasher.js';
import { createTokenService } from './domain/token-service.js';
import { createApiKeyRepository } from './infrastructure/database/api-key.repository.js';
import { createCatalogoRepository } from './infrastructure/database/catalogo.repository.js';
import { createCodigoConfirmacionRepository } from './infrastructure/database/codigo-confirmacion.repository.js';
import { createCodigoLoginRepository } from './infrastructure/database/codigo-login.repository.js';
import { closePool, createPool } from './infrastructure/database/pool.js';
import { createLogSessionRepository } from './infrastructure/database/log-session.repository.js';
import { createUsuarioRepository } from './infrastructure/database/usuario.repository.js';
import { createMailSender } from './infrastructure/mail/mailer.js';
import { createLogger } from './shared/logger.js';
import { createApIdentityServer } from './infrastructure/ap-identity.js';

const main = async (): Promise<void> => {
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const pool = await createPool(config);
  const tokenService = createTokenService(config);
  const apIdentity = process.env.AP_IDENTITY_PORT
    ? await createApIdentityServer(pool, tokenService)
    : undefined;

  const usuarios = createUsuarioRepository(pool);
  const repositorioCodigos = createCodigoConfirmacionRepository(pool);
  const repositorioCodigosAcceso = createCodigoLoginRepository(pool);
  const hasher = createPasswordHasher();
  const codigos = createCodigoConfirmacionService({
    codigos: repositorioCodigos,
    usuarios,
    hasher,
    config,
    logger,
  });

  const codigosAcceso = createCodigoLoginService({
    codigos: repositorioCodigosAcceso,
    usuarios,
    hasher,
    config,
    logger,
  });

  const authService = createAuthService({
    usuarios,
    codigos,
    codigosAcceso,
    sesiones: createLogSessionRepository(pool, Boolean(apIdentity)),
    tokens: tokenService,
    correo: createMailService(createMailSender(config, logger)),
    config,
    logger,
  });

  const app = createApp({
    config,
    logger,
    authService,
    apiKeyService: createApiKeyService(createApiKeyRepository(pool)),
    tokenService,
    catalogoRepository: createCatalogoRepository(pool),
  });

  const servidor = app.listen(config.port, () => {
    logger.info('Microservicio de login en escucha', {
      puerto: config.port,
      ambiente: config.ambiente,
      prefijo: `/backend/${config.ambiente}/v${config.apiVersion}`,
    });
  });

  const detener = (senal: string): void => {
    logger.info('Cerrando el microservicio de login', { senal });
    apIdentity?.close();
    servidor.close(() => {
      closePool(pool)
        .catch((error: unknown) => {
          logger.error('No fue posible cerrar el pool de la base de datos', {
            error: error instanceof Error ? error.message : String(error),
          });
        })
        .finally(() => {
          process.exit(0);
        });
    });
  };

  process.on('SIGTERM', () => {
    void detener('SIGTERM');
  });
  process.on('SIGINT', () => {
    void detener('SIGINT');
  });
};

main().catch((error: unknown) => {
  process.stderr.write(
    `No fue posible iniciar el microservicio de login: ${
      error instanceof Error ? error.message : String(error)
    }\n`,
  );
  process.exit(1);
});
