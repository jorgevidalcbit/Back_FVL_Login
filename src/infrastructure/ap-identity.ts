import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import sql from 'mssql';
import type { TokenService } from '../domain/token-service.js';
import { sha256 } from '../shared/crypto.js';
import type { Database } from './database/pool.js';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** Internal listener. Trust only the CA designated for AP service clients. */
export async function createApIdentityServer(pool: Database, tokens: TokenService) {
  const port = Number(process.env.AP_IDENTITY_PORT);
  const activeSiteId = process.env.AP_IDENTITY_CONTEXT?.trim();
  const cert = process.env.AP_IDENTITY_SERVER_CERT_PATH;
  const key = process.env.AP_IDENTITY_SERVER_KEY_PATH;
  const ca = process.env.AP_IDENTITY_CLIENT_CA_PATH;
  if (!Number.isInteger(port) || port < 1 || port > 65535 ||
      !activeSiteId || activeSiteId.length > 64 || !cert || !key || !ca) {
    throw new Error('Configuración incompleta de la fachada interna AP.');
  }
  await pool.request().query('SELECT TOP (0) ap_installation_id FROM dbo.log_session');
  const server = createServer({
    cert: readFileSync(cert), key: readFileSync(key), ca: readFileSync(ca),
    requestCert: true, rejectUnauthorized: true, minVersion: 'TLSv1.2',
  }, async (request, response) => {
    const send = (status: number, data: object) => {
      response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(data));
    };
    if (request.method !== 'POST' || request.url !== '/internal/v1/authorization/session-context') {
      return send(404, { code: 'NOT_FOUND' });
    }
    const token = /^Bearer ([^\s,]+)$/i.exec(request.headers.authorization ?? '')?.[1];
    const apiKey = request.headers['x-api-key'];
    if (!token) return send(401, { code: 'AUTH_REQUIRED' });
    if (typeof apiKey !== 'string' || !apiKey || /[\s,]/.test(apiKey)) {
      return send(403, { code: 'FORBIDDEN' });
    }
    let claims;
    try {
      claims = tokens.verificarTokenAcceso(token);
    } catch {
      return send(401, { code: 'AUTH_REQUIRED' });
    }
    if (!uuid.test(claims.sid) || !uuid.test(claims.sub)) {
      return send(401, { code: 'AUTH_REQUIRED' });
    }
    try {
      const { recordset } = await pool.request()
        .input('sid', sql.UniqueIdentifier, claims.sid)
        .input('subject', sql.UniqueIdentifier, claims.sub)
        .input('apiHash', sql.Char(64), sha256(apiKey))
        .query<{ estado: string; installationId: string | null; revocado: boolean }>(`
          SELECT u.estado, k.uuid AS installationId, k.revocado
          FROM dbo.log_session AS s
          JOIN dbo.usuario AS u ON u.uuid = s.uuid_usuario
          LEFT JOIN dbo.api_key AS k ON k.uuid = s.ap_installation_id AND k.key_hash = @apiHash
          WHERE s.uuid = @sid AND s.uuid_usuario = @subject AND s.successful = 1
            AND s.revoked_at IS NULL AND s.refresh_expires_at > SYSUTCDATETIME()
        `);
      const session = recordset[0];
      if (!session) return send(401, { code: 'AUTH_REQUIRED' });
      if (session.revocado) return send(403, { code: 'INSTALLATION_KEY_REVOKED' });
      if (session.estado !== 'A' || !session.installationId) return send(403, { code: 'FORBIDDEN' });
      return send(200, { subject: claims.sub, installationId: session.installationId, activeSiteId });
    } catch {
      return send(503, { code: 'SERVICE_UNAVAILABLE' });
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', () => {
      server.off('error', reject);
      resolve();
    });
  });
  return server;
}
