import { spawnSync } from 'node:child_process';
import sql from 'mssql';

const environment = process.env.APP_ENV ?? '';
const dbServer = process.env.DB_SERVER ?? '';
const dbPort = Number(process.env.DB_PORT);
const dbDatabase = process.env.DB_DATABASE ?? '';
const dbUser = process.env.DB_USER ?? '';
const dbPassword = process.env.DB_PASSWORD ?? '';
const dbEncrypt = process.env.DB_ENCRYPT === 'true';
const trustServerCertificate = process.env.DB_TRUST_SERVER_CERTIFICATE === 'true';
const localLoginUser = process.env.LOCAL_LOGIN_DB_USER ?? '';
const localLoginPassword = process.env.LOCAL_LOGIN_DB_PASSWORD ?? '';

if (
  environment !== 'dev' ||
  dbServer !== 'sqlserver' ||
  dbDatabase !== 'FVL_Login_Local' ||
  dbUser !== 'sa' ||
  !Number.isInteger(dbPort) ||
  dbPort !== 1433 ||
  !dbPassword
) {
  throw new Error('El inicializador solo admite el SQL Server local del proyecto.');
}

if (!/^[A-Za-z][A-Za-z0-9_]{0,30}$/.test(localLoginUser)) {
  throw new Error('LOCAL_LOGIN_DB_USER no cumple el formato local permitido.');
}

if (!/^[A-Za-z0-9_-]{32,96}Aa1!$/.test(localLoginPassword)) {
  throw new Error('LOCAL_LOGIN_DB_PASSWORD debe ser un secreto local aleatorio generado por la guía.');
}

const migration = spawnSync('npm', ['run', 'db:init'], {
  cwd: process.cwd(),
  env: process.env,
  stdio: 'inherit',
});

if (migration.error) throw migration.error;
if (migration.status !== 0) {
  throw new Error(`La inicialización del esquema terminó con código ${migration.status ?? 'desconocido'}.`);
}

const connection = {
  server: dbServer,
  port: dbPort,
  user: dbUser,
  password: dbPassword,
  connectionTimeout: 15000,
  options: {
    encrypt: dbEncrypt,
    trustServerCertificate,
  },
};

const quoteIdentifier = (value) => `[${value.replaceAll(']', ']]')}]`;
const loginIdentifier = quoteIdentifier(localLoginUser);
const loginPasswordLiteral = `N''${localLoginPassword}''`;
const masterPool = new sql.ConnectionPool({ ...connection, database: 'master' });

try {
  await masterPool.connect();
  await masterPool.request().input('loginName', sql.NVarChar(128), localLoginUser).query(`
    IF NOT EXISTS (SELECT 1 FROM sys.sql_logins WHERE name = @loginName)
    BEGIN
      EXEC(N'CREATE LOGIN ${loginIdentifier} WITH PASSWORD=${loginPasswordLiteral}, CHECK_POLICY=ON, CHECK_EXPIRATION=OFF');
    END;
  `);
} finally {
  if (masterPool.connected) await masterPool.close();
}

const appPool = new sql.ConnectionPool({ ...connection, database: dbDatabase });

try {
  await appPool.connect();
  const userRequest = appPool.request().input('loginName', sql.NVarChar(128), localLoginUser);
  await userRequest.query(`
    IF DATABASE_PRINCIPAL_ID(@loginName) IS NULL
    BEGIN
      DECLARE @createUser nvarchar(max) =
        N'CREATE USER ' + QUOTENAME(@loginName) + N' FOR LOGIN ' + QUOTENAME(@loginName);
      EXEC(@createUser);
    END;
  `);

  for (const roleName of ['db_datareader', 'db_datawriter']) {
    await appPool
      .request()
      .input('loginName', sql.NVarChar(128), localLoginUser)
      .input('roleName', sql.NVarChar(128), roleName)
      .query(`
        IF NOT EXISTS (
          SELECT 1
          FROM sys.database_role_members AS membership
          JOIN sys.database_principals AS role_principal
            ON role_principal.principal_id = membership.role_principal_id
          JOIN sys.database_principals AS member_principal
            ON member_principal.principal_id = membership.member_principal_id
          WHERE role_principal.name = @roleName AND member_principal.name = @loginName
        )
        BEGIN
          DECLARE @addMember nvarchar(max) =
            N'ALTER ROLE ' + QUOTENAME(@roleName) + N' ADD MEMBER ' + QUOTENAME(@loginName);
          EXEC(@addMember);
        END;
      `);
  }
} finally {
  if (appPool.connected) await appPool.close();
}

process.stdout.write('Esquema local de login aplicado y usuario de aplicación creado.\n');
